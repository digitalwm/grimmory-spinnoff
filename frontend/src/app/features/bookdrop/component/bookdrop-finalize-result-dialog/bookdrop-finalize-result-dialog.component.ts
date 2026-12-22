import {Component, inject, OnDestroy} from '@angular/core';
import {DatePipe} from '@angular/common';
import {BookdropConflictAction, BookdropFileResult, BookdropFinalizeProgress, BookdropFinalizeResult, BookdropService} from '../../service/bookdrop.service';
import {DynamicDialogConfig, DynamicDialogRef} from "@openng/optimus-ui/dynamicdialog";
import {Button} from '@openng/optimus-ui/button';
import {TranslocoDirective} from '@jsverse/transloco';
import {Subscription, of, timer} from 'rxjs';
import {catchError, switchMap, takeWhile} from 'rxjs/operators';

@Component({
  selector: 'app-bookdrop-finalize-result-dialog',
  imports: [
    DatePipe,
    Button,
    TranslocoDirective
  ],
  templateUrl: './bookdrop-finalize-result-dialog.component.html',
  styleUrl: './bookdrop-finalize-result-dialog.component.scss'
})
export class BookdropFinalizeResultDialogComponent implements OnDestroy {
  public ref = inject(DynamicDialogRef);
  public config = inject(DynamicDialogConfig);
  private readonly bookdropService = inject(BookdropService);

  result: BookdropFinalizeResult = this.config.data.result;
  get conflicts(): BookdropFileResult[] {
    return this.result.results.filter(row => row.conflict && row.fileId != null);
  }
  readonly choices = new Map<number, BookdropConflictAction>();
  applying = false;
  applyError = false;
  resolvedCount = 0;
  applyProgress: BookdropFinalizeProgress | null = null;
  discardedCount = 0;
  private progressPolling?: Subscription;

  constructor() {
    this.conflicts.forEach(row => this.choices.set(row.fileId!, 'DELETE'));
  }

  setChoice(fileId: number, choice: string): void {
    if (choice === 'DELETE' || choice === 'OVERWRITE' || choice === 'COPY_ALONGSIDE') {
      this.choices.set(fileId, choice);
    } else {
      this.choices.delete(fileId);
    }
  }

  get canApply(): boolean {
    return this.conflicts.length > 0 && this.conflicts.every(row => this.choices.has(row.fileId!));
  }

  formatBytes(bytes?: number): string {
    if (bytes == null) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  incomingEpubPreferred(row: BookdropFileResult): boolean {
    return this.fileExtension(row.fileName) === 'epub' && this.fileExtension(row.targetFileName) !== 'epub';
  }

  private fileExtension(fileName?: string): string {
    const name = fileName?.split(/[\\/]/).pop() ?? '';
    const dot = name.lastIndexOf('.');
    return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
  }

  applyChoices(): void {
    if (!this.canApply || this.applying) return;
    this.applying = true;
    this.applyError = false;
    this.applyProgress = null;
    const progressId = crypto.randomUUID();
    const resolutions = this.conflicts.map(row => ({
      fileId: row.fileId!,
      action: this.choices.get(row.fileId!)!,
      libraryId: row.libraryId,
      pathId: row.pathId,
      metadata: row.metadata,
    }));
    const appliedActions = new Map(resolutions.map(resolution => [resolution.fileId, resolution.action]));
    this.progressPolling?.unsubscribe();
    this.progressPolling = timer(0, 700).pipe(
      switchMap(() => this.bookdropService.getFinalizeProgress(progressId).pipe(catchError(() => of(null)))),
      takeWhile(progress => progress === null || !progress.complete, true),
    ).subscribe(progress => {
      if (progress) this.applyProgress = progress;
    });
    this.bookdropService.resolveFinalizeConflicts(resolutions, progressId).subscribe({
      next: results => {
        results.forEach(result => {
          this.updateResult(result);
          if (result.success) {
            this.result.failed = Math.max(0, this.result.failed - 1);
            if (appliedActions.get(result.fileId!) === 'DELETE') {
              this.discardedCount++;
            } else {
              this.result.successfullyImported++;
            }
          }
        });
        this.resolvedCount += results.filter(result => result.success).length;
        this.applying = false;
        this.progressPolling?.unsubscribe();
      },
      error: () => {
        this.applyError = true;
        this.applying = false;
        this.progressPolling?.unsubscribe();
      },
    });
  }

  private updateResult(result: BookdropFileResult): void {
    const index = this.result.results.findIndex(row => row.fileId === result.fileId);
    if (index >= 0) {
      const previous = this.result.results[index];
      this.result.results[index] = {
        ...previous,
        ...result,
        conflict: result.success ? false : previous.conflict,
        targetFileName: previous.targetFileName,
        incomingSizeBytes: previous.incomingSizeBytes,
        targetSizeBytes: previous.targetSizeBytes,
        metadata: previous.metadata,
        libraryId: previous.libraryId,
        pathId: previous.pathId,
      };
    }
    if (result.success && result.fileId != null) this.choices.delete(result.fileId);
  }

  ngOnDestroy(): void {
    this.progressPolling?.unsubscribe();
    this.ref?.close();
  }
}
