import {ChangeDetectorRef, Component, DestroyRef, inject, OnInit, QueryList, signal, ViewChildren} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {startWith, take, tap, exhaustMap, takeWhile, catchError, concatMap, finalize} from 'rxjs/operators';
import {timer, of, from} from 'rxjs';
import {Subscription} from 'rxjs';
import {PageTitleService} from "../../../../shared/service/page-title.service";

import {BookdropFile, MetadataRetryResult, BookdropFinalizePayload, BookdropFinalizeResult, BookdropFinalizeProgress, BookdropService, FileExtractionResult, BulkEditRequest as BackendBulkEditRequest, BulkEditResult as BackendBulkEditResult} from '../../service/bookdrop.service';
import {BookdropFileService} from '../../service/bookdrop-file.service';
import {LibraryService} from '../../../book/service/library.service';
import {Library} from '../../../book/model/library.model';

import {ProgressSpinner} from '@openng/optimus-ui/progressspinner';
import {FormControl, FormGroup, FormsModule} from '@angular/forms';
import {Button} from '@openng/optimus-ui/button';
import {Select} from '@openng/optimus-ui/select';
import {Tooltip} from '@openng/optimus-ui/tooltip';
import {Divider} from '@openng/optimus-ui/divider';
import {ConfirmationService, MessageService} from '@openng/optimus-ui/api';

import {InputGroup} from '@openng/optimus-ui/inputgroup';
import {InputGroupAddon} from '@openng/optimus-ui/inputgroupaddon';

import {AppSettingsService} from '../../../../shared/service/app-settings.service';
import {BookMetadata} from '../../../book/model/book.model';
import {UrlHelperService} from '../../../../shared/service/url-helper.service';
import {MetadataProviderFieldsService} from '../../../../shared/metadata';
import {Checkbox} from '@openng/optimus-ui/checkbox';
import {NgClass} from '@angular/common';
import {Paginator} from '@openng/optimus-ui/paginator';
import {ActivatedRoute} from '@angular/router';
import {BookdropFileMetadataPickerComponent} from '../bookdrop-file-metadata-picker/bookdrop-file-metadata-picker.component';
import {BookdropBulkEditDialogComponent, BulkEditResult} from '../bookdrop-bulk-edit-dialog/bookdrop-bulk-edit-dialog.component';
import {BookdropPatternExtractDialogComponent} from '../bookdrop-pattern-extract-dialog/bookdrop-pattern-extract-dialog.component';
import {DialogLauncherService} from '../../../../shared/services/dialog-launcher.service';
import {TranslocoDirective, TranslocoService} from '@jsverse/transloco';

export interface BookdropFileUI {
  file: BookdropFile;
  metadataForm: FormGroup;
  copiedFields: Record<string, boolean>;
  savedFields: Record<string, boolean>;
  selected: boolean;
  showDetails: boolean;
  selectedLibraryId: string | null;
  selectedPathId: string | null;
  availablePaths: { id: string; name: string }[];
}

@Component({
  selector: 'app-bookdrop-file-review-component',
  standalone: true,
  templateUrl: './bookdrop-file-review.component.html',
  styleUrl: './bookdrop-file-review.component.scss',
  imports: [
    ProgressSpinner,
    FormsModule,
    Button,
    Select,
    BookdropFileMetadataPickerComponent,
    Tooltip,
    Divider,
    Checkbox,
    NgClass,
    Paginator,
    InputGroup,
    InputGroupAddon,
    TranslocoDirective,
  ],
})
export class BookdropFileReviewComponent implements OnInit {
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly bookdropService = inject(BookdropService);
  private readonly bookdropFileService = inject(BookdropFileService);
  private readonly libraryService = inject(LibraryService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogLauncherService = inject(DialogLauncherService);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly messageService = inject(MessageService);
  private readonly urlHelper = inject(UrlHelperService);
  private readonly providerFields = inject(MetadataProviderFieldsService);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly pageTitle = inject(PageTitleService);
  private readonly t = inject(TranslocoService);

  @ViewChildren('metadataPicker') metadataPickers!: QueryList<BookdropFileMetadataPickerComponent>;

  uploadPattern = '';
  _defaultLibraryId: string | null = null;

  defaultPathId: string | null = null;
  bookdropFileUis: BookdropFileUI[] = [];
  fileUiCache: Record<number, BookdropFileUI> = {};
  copiedFlags: Record<number, boolean> = {};
  readonly loading = signal(true);
  saving = false;
  finalizeProgress: BookdropFinalizeProgress | null = null;
  processingAction: 'delete' | 'finalize' | null = null;
  progressPollingError = false;
  private progressCompletionHandled = false;
  private finalizeProgressPolling?: Subscription;
  private activeProgressId?: string;
  private finalizeRequestFailed = false;
  private finalizeResultRecoveryStarted = false;
  private pageLoadRequestId = 0;
  includeCoversOnCopy = true;

  pageSize = 150;
  pageSizeOptions = [
    {label: '50', value: 50},
    {label: '100', value: 100},
    {label: '150', value: 150},
  ];
  totalRecords = 0;
  currentPage = 0;

  selectAllAcrossPages = false;
  excludedFiles = new Set<number>();

  ngOnInit(): void {
    this.pageTitle.setPageTitle(this.t.translate('bookdrop.fileReview.title'));

    this.activatedRoute.queryParams
      .pipe(startWith({}), tap(() => {
        this.loading.set(true);
        this.loadPage(0);
      }))
      .subscribe();

    const settings = this.appSettingsService.appSettings();
    if (settings) {
      this.uploadPattern = settings.uploadPattern ?? '';
    }
  }

  get defaultLibraryId() {
    return this._defaultLibraryId;
  }

  set defaultLibraryId(value: string | null) {
    this._defaultLibraryId = value;

    const selected = this.libraries.find((lib) => lib?.id && String(lib.id) === value)

    if (selected?.paths.length === 1) {
      this.defaultPathId = String(selected.paths[0].id)
    }
  }

  get libraries(): Library[] {
    return this.libraryService.libraries();
  }

  get libraryOptions() {
    if (!this.libraries) return [];
    return this.libraries.map(lib => ({label: lib.name, value: String(lib.id ?? '')}));
  }

  get selectedLibraryPaths() {
    if (!this.libraries) return [];
    const selectedLibrary = this.libraries.find(lib => String(lib.id) === this.defaultLibraryId);
    return selectedLibrary?.paths.map(path => ({label: path.path, value: String(path.id ?? '')})) ?? [];
  }

  get canApplyDefaults(): boolean {
    return !!(this.defaultLibraryId && this.defaultPathId);
  }

  get canFinalize(): boolean {
    if (this.selectAllAcrossPages) {
      return (this.totalRecords - this.excludedFiles.size) > 0 && this.areAllSelectedHaveLibraryAndPath();
    }
    const selectedFiles = this.bookdropFileUis.filter(f => f.selected);
    if (selectedFiles.length === 0) return false;
    return selectedFiles.every(f => f.selectedLibraryId && f.selectedPathId);
  }

  get hasSelectedFiles(): boolean {
    if (this.selectAllAcrossPages) {
      return this.totalRecords > this.excludedFiles.size;
    } else {
      return Object.values(this.fileUiCache).some(file => file.selected);
    }
  }

  get selectedCount(): number {
    if (this.selectAllAcrossPages) {
      return this.totalRecords - this.excludedFiles.size;
    } else {
      return Object.values(this.fileUiCache).filter(file => file.selected).length;
    }
  }

  loadPage(page: number): void {
    const requestId = ++this.pageLoadRequestId;
    this.loading.set(true);
    this.bookdropService.getPendingFiles(page, this.pageSize)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: response => {
          if (requestId !== this.pageLoadRequestId) return;
          const lastPage = Math.max(0, Math.ceil(response.page.totalElements / this.pageSize) - 1);
          if (page > lastPage) {
            this.loadPage(lastPage);
            return;
          }
          this.bookdropFileUis = response.content.map(file => {
            const cached = this.fileUiCache[file.id];
            if (cached) {
              cached.file = file;
              return cached;
            } else {
              const fresh = this.createFileUI(file);

              if (this.defaultLibraryId) {
                const selectedLib = this.libraries.find(l => String(l.id) === this.defaultLibraryId);
                const selectedPaths = selectedLib?.paths ?? [];
                fresh.selectedLibraryId = this.defaultLibraryId;
                fresh.availablePaths = selectedPaths.map(p => ({id: String(p.id ?? ''), name: p.path}));
                fresh.selectedPathId = this.defaultPathId ?? null;
              }

              this.fileUiCache[file.id] = fresh;
              return fresh;
            }
          });
          this.totalRecords = response.page.totalElements;
          this.currentPage = page;
          this.loading.set(false);
          this.syncCurrentPageSelection();
          this.changeDetector.markForCheck();
        },
        error: err => {
          if (requestId !== this.pageLoadRequestId) return;
          console.error('Error loading files:', err);
          this.loading.set(false);
          this.changeDetector.markForCheck();
        }
      });
  }

  private async loadAllPagesIntoCache(): Promise<void> {
    const totalPages = Math.ceil(this.totalRecords / this.pageSize);
    const pagePromises: Promise<void>[] = [];

    for (let page = 0; page < totalPages; page++) {
      const promise = new Promise<void>((resolve, reject) => {
        this.bookdropService.getPendingFiles(page, this.pageSize)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: response => {
              response.content.forEach(file => {
                if (!this.fileUiCache[file.id]) {
                  const fresh = this.createFileUI(file);

                  if (this.defaultLibraryId) {
                    const selectedLib = this.libraries.find(l => String(l.id) === this.defaultLibraryId);
                    const selectedPaths = selectedLib?.paths ?? [];
                    fresh.selectedLibraryId = this.defaultLibraryId;
                    fresh.availablePaths = selectedPaths.map(p => ({id: String(p.id ?? ''), name: p.path}));
                    fresh.selectedPathId = this.defaultPathId ?? null;
                  }

                  this.fileUiCache[file.id] = fresh;
                }
              });
              resolve();
            },
            error: err => {
              console.error('Error loading page:', err);
              reject(err);
            }
          });
      });
      pagePromises.push(promise);
    }

    await Promise.all(pagePromises);
  }

  onLibraryChange(file: BookdropFileUI): void {
    const lib = this.libraries.find(l => String(l.id) === file.selectedLibraryId);
    file.availablePaths = lib?.paths.map(p => ({id: String(p.id ?? ''), name: p.path})) ?? [];
    file.selectedPathId = file.availablePaths.length === 1 ? file.availablePaths[0].id : null;
  }

  onMetadataCopied(fileId: number, copied: boolean): void {
    this.copiedFlags[fileId] = copied;
  }

  applyLibraryDefaults(): void {
    if (!this.defaultLibraryId || !this.libraries) return;

    const selectedLib = this.libraries.find(l => String(l.id) === this.defaultLibraryId);
    const selectedPaths = selectedLib?.paths ?? [];

    this.getSelectedFiles().map(fileUi => {
      const cachedfUi = this.fileUiCache[fileUi.file.id];
      cachedfUi.selectedLibraryId = this.defaultLibraryId;
      cachedfUi.availablePaths = selectedPaths.map(path => ({id: String(path.id), name: path.path}));
      cachedfUi.selectedPathId = this.defaultPathId ?? null;
    });
  }

  readonly retryProgress = signal('');
  readonly retryingMetadata = signal(false);

  get canRetryMetadata(): boolean {
    return !this.retryingMetadata() && !this.selectAllAcrossPages &&
      this.bookdropFileUis.some(row => row.selected && !row.file.fetchedMetadata);
  }

  retrySelectedMetadata(): void {
    if (!this.canRetryMetadata) return;
    const ids = this.bookdropFileUis.filter(row => row.selected && !row.file.fetchedMetadata).map(row => row.file.id);
    const counts: Partial<Record<MetadataRetryResult, number>> = {};
    let checked = 0;
    this.retryingMetadata.set(true);
    this.retryProgress.set(`0/${ids.length}`);
    from(ids).pipe(
      concatMap(id => this.bookdropService.retryMetadata(id).pipe(catchError(() => of('PROVIDER_ERROR' as const)))),
      takeWhile(result => !['PROVIDER_ERROR', 'PROVIDER_UNAVAILABLE', 'BUSY'].includes(result), true),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.retryingMetadata.set(false)),
    ).subscribe({
      next: result => {
        counts[result] = (counts[result] ?? 0) + 1;
        this.retryProgress.set(`${++checked}/${ids.length}`);
      },
      complete: () => {
        if (this.destroyRef.destroyed) return;
        const stopped = checked < ids.length || counts.PROVIDER_ERROR || counts.PROVIDER_UNAVAILABLE || counts.BUSY;
        const key = 'bookdrop.fileReview.';
        const detail = this.t.translate(key + 'retryResult', {
          checked, total: ids.length, matches: counts.MATCHED ?? 0, noMatch: counts.NO_MATCH ?? 0,
          rejected: counts.REJECTED ?? 0, weak: counts.INSUFFICIENT_IDENTITY ?? 0,
          skipped: (counts.ALREADY_MATCHED ?? 0) + (counts.CHANGED ?? 0),
        });
        this.messageService.add({
          severity: stopped ? 'warn' : 'info',
          summary: this.t.translate(key + (stopped ? 'retryStopped' : 'retryDone')),
          detail, life: 12000,
        });
        this.loadPage(this.currentPage);
      },
    });
  }

  get hasCopyableMetadata(): boolean {
    return this.getSelectedFiles().some(row => !row.file.metadataMatchRejected && !!row.file.fetchedMetadata?.title);
  }

  copyMetadata(): void {
    this.getSelectedFiles().forEach(fileUi => {
      const cachedfUi = this.fileUiCache[fileUi.file.id];
      const fetched = cachedfUi.file.fetchedMetadata;
      const form = cachedfUi.metadataForm;
      if (!fetched || cachedfUi.file.metadataMatchRejected) return;
      for (const key of Object.keys(fetched)) {
        const value = fetched[key as keyof typeof fetched];
        if (key === 'thumbnailUrl' && (!this.includeCoversOnCopy || typeof value !== 'string' || !value.trim())) continue;
        if (value != null) {
          form.get(key)?.setValue(value);
          cachedfUi.copiedFields[key] = true;
        }
      }
      this.onMetadataCopied(cachedfUi.file.id, true);
    });
  }


  resetMetadata(): void {
    const selectedFiles = this.getSelectedFiles();

    selectedFiles.forEach(fileUi => {
      const original = fileUi.file.originalMetadata;
      fileUi.metadataForm.patchValue({
        title: original?.title || null,
        subtitle: original?.subtitle || null,
        authors: [...(original?.authors ?? [])].sort(),
        categories: [...(original?.categories ?? [])].sort(),
        moods: [...(original?.moods ?? [])].sort(),
        tags: [...(original?.tags ?? [])].sort(),
        publisher: original?.publisher || null,
        publishedDate: original?.publishedDate || null,
        isbn10: original?.isbn10 ?? null,
        isbn13: original?.isbn13 ?? null,
        description: original?.description ?? null,
        pageCount: original?.pageCount ?? null,
        language: original?.language ?? null,
        seriesName: original?.seriesName ?? null,
        seriesNumber: original?.seriesNumber ?? null,
        seriesTotal: original?.seriesTotal ?? null,
        thumbnailUrl: this.urlHelper.getBookdropCoverUrl(fileUi.file.id),
        ...Object.fromEntries(this.providerFields.fields().map(field => [field.name, original?.[field.name] ?? null])),
      });
      fileUi.copiedFields = {};
      fileUi.savedFields = {};
      this.copiedFlags[fileUi.file.id] = false;
    });
  }

  selectAll(selected: boolean): void {
    if (selected) {
      this.selectAllAcrossPages = false;
      this.bookdropFileUis.forEach(file => file.selected = true);
    } else {
      this.selectAllAcrossPages = false;
      this.excludedFiles.clear();
      Object.values(this.fileUiCache).forEach(file => file.selected = false);
      this.bookdropFileUis.forEach(file => file.selected = false);
    }
  }

  selectAllPages(): void {
    this.selectAllAcrossPages = true;
    this.excludedFiles.clear();
    Object.values(this.fileUiCache).forEach(file => file.selected = true);
    this.bookdropFileUis.forEach(file => file.selected = true);
  }

  onPageSizeChange(): void {
    this.selectAllAcrossPages = false;
    this.excludedFiles.clear();
    this.loadPage(0);
  }

  toggleFileSelection(fileId: number, selected: boolean): void {
    if (this.selectAllAcrossPages) {
      if (!selected) {
        this.excludedFiles.add(fileId);
      } else {
        this.excludedFiles.delete(fileId);
      }
      const cachedFile = this.fileUiCache[fileId];
      if (cachedFile) cachedFile.selected = selected;
    } else {
      const cachedFile = this.fileUiCache[fileId];
      if (cachedFile) cachedFile.selected = selected;
    }
    this.syncCurrentPageSelection();
  }

  confirmReset(): void {
    const selectedCount = this.selectedCount;
    if (selectedCount === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: this.t.translate('bookdrop.fileReview.toast.noFilesSelectedSummary'),
        detail: this.t.translate('bookdrop.fileReview.toast.noFilesResetDetail'),
      });
      return;
    }

    this.confirmationService.confirm({
      message: this.t.translate('bookdrop.fileReview.toast.confirmResetMessage'),
      header: this.t.translate('bookdrop.fileReview.toast.confirmResetHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.t.translate('bookdrop.fileReview.toast.confirmResetAccept'),
      rejectLabel: this.t.translate('common.cancel'),
      rejectButtonProps: {
        severity: 'secondary',
        outlined: true
      },
      acceptButtonProps: {
        severity: 'danger',
        outlined: true
      },
      accept: () => this.resetMetadata()
    });
  }

  confirmFinalize(): void {
    const selectedCount = this.selectedCount;
    if (selectedCount === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: this.t.translate('bookdrop.fileReview.toast.noFilesSelectedSummary'),
        detail: this.t.translate('bookdrop.fileReview.toast.noFilesFinalizeDetail'),
      });
      return;
    }
    this.finalizeImport();
  }

  confirmDelete(): void {
    const selectedCount = this.selectedCount;
    if (selectedCount === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: this.t.translate('bookdrop.fileReview.toast.noFilesSelectedSummary'),
        detail: this.t.translate('bookdrop.fileReview.toast.noFilesDeleteDetail'),
      });
      return;
    }

    this.confirmationService.confirm({
      message: this.t.translate('bookdrop.fileReview.toast.confirmDeleteMessage', {count: selectedCount}),
      header: this.t.translate('bookdrop.fileReview.toast.confirmDeleteHeader'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.t.translate('bookdrop.fileReview.toast.confirmDeleteAccept'),
      rejectLabel: this.t.translate('common.cancel'),
      rejectButtonProps: {
        severity: 'secondary',
        outlined: true
      },
      acceptButtonProps: {
        severity: 'danger',
        outlined: true
      },
      accept: () => {
        const payload: { progressId: string; selectAll: boolean; excludedIds?: number[]; selectedIds?: number[] } = {
          progressId: this.startProgress('delete', selectedCount),
          selectAll: this.selectAllAcrossPages,
        };

        if (this.selectAllAcrossPages) {
          payload.excludedIds = Array.from(this.excludedFiles);
        } else {
          payload.selectedIds = Object.values(this.fileUiCache)
            .filter(file => file.selected)
            .map(file => file.file.id);
        }

        this.saving = true;
        this.bookdropService.discardFiles(payload).subscribe({
          next: () => {
            this.stopProgress();
            this.messageService.add({
              severity: 'success',
              summary: this.t.translate('bookdrop.fileReview.toast.filesDeletedSummary'),
              detail: this.t.translate('bookdrop.fileReview.toast.filesDeletedDetail'),
            });

            this.getSelectedFiles().forEach(file => delete this.fileUiCache[file.file.id]);

            this.selectAllAcrossPages = false;
            this.excludedFiles.clear();
            this.bookdropFileService.refresh();
            this.loadPage(this.currentPage);
          },
          error: (err) => {
            console.error('Error deleting files:', err);
            this.stopProgress();
            this.messageService.add({
              severity: 'error',
              summary: this.t.translate('bookdrop.fileReview.toast.deleteFailedSummary'),
              detail: this.t.translate('bookdrop.fileReview.toast.deleteFailedDetail'),
            });
          },
        });
      },
    });
  }

  private areAllSelectedHaveLibraryAndPath(): boolean {
    return Object.values(this.fileUiCache).every(file => {
      if (this.selectAllAcrossPages) {
        if (this.excludedFiles.has(file.file.id)) return true;
        return file.selectedLibraryId != null && file.selectedPathId != null;
      } else {
        if (!file.selected) return true;
        return file.selectedLibraryId != null && file.selectedPathId != null;
      }
    });
  }

  private syncCurrentPageSelection(): void {
    if (this.selectAllAcrossPages) {
      this.bookdropFileUis.forEach(fileUi => {
        fileUi.selected = !this.excludedFiles.has(fileUi.file.id);
        const cachedFile = this.fileUiCache[fileUi.file.id];
        if (cachedFile) cachedFile.selected = fileUi.selected;
      });
    }
  }

  private finalizeImport(): void {
    this.saving = true;

    const selectedFiles = this.getSelectedFiles();

    const files = selectedFiles.map(fileUi => {
      const rawMetadata = fileUi.metadataForm.value;
      const metadata = {...rawMetadata};

      if (metadata.thumbnailUrl?.includes('/api/v1/media/bookdrop')) {
        delete metadata.thumbnailUrl;
      }

      return {
        fileId: fileUi.file.id,
        libraryId: Number(fileUi.selectedLibraryId),
        pathId: Number(fileUi.selectedPathId),
        metadata,
      };
    });

    const payload: BookdropFinalizePayload = {
      progressId: this.startProgress('finalize', this.selectAllAcrossPages ? this.totalRecords - this.excludedFiles.size : files.length),
      selectAll: this.selectAllAcrossPages,
      excludedIds: this.selectAllAcrossPages ? Array.from(this.excludedFiles) : undefined,
      defaultLibraryId: this.defaultLibraryId ? Number(this.defaultLibraryId) : undefined,
      defaultPathId: this.defaultPathId ? Number(this.defaultPathId) : undefined,
      files,
    };

    this.bookdropService.finalizeImport(payload).subscribe({
      next: (result: BookdropFinalizeResult) => {
        this.handleFinalizeResult(result, this.progressCompletionHandled);
      },
      error: (err) => {
        const completionAlreadyReported = this.progressCompletionHandled;
        console.error('Error finalizing import:', err);
        if (completionAlreadyReported) {
          if (this.activeProgressId) this.recoverFinalizeResult(this.activeProgressId);
        } else if (this.isUncertainFinalizeResponse(err) || (this.finalizeProgress && !this.finalizeProgress.complete
          && (this.finalizeProgress.processed > 0 || this.finalizeProgress.phase === 'Moving books into their libraries'))) {
          // Reverse proxies can close the long-running finalize response while
          // the per-file server operation is still making progress. Keep polling
          // and recover the detailed results when the server marks it complete.
          this.finalizeRequestFailed = true;
          this.changeDetector.markForCheck();
        } else {
          this.stopProgress();
          this.messageService.add({
            severity: 'error',
            summary: this.t.translate('bookdrop.fileReview.toast.importFailedSummary'),
            detail: this.t.translate('bookdrop.fileReview.toast.importFailedDetail'),
          });
        }
      }
    });
  }

  private isUncertainFinalizeResponse(error: {status?: number}): boolean {
    // A dropped connection or gateway timeout does not tell us whether the
    // server stopped processing. Trust the progress/result endpoints instead.
    return error?.status === 0 || error?.status === 502 || error?.status === 503 || error?.status === 504;
  }

  private handleFinalizeResult(result: BookdropFinalizeResult, completionAlreadyReported: boolean): void {
    this.stopProgress();
    if (!completionAlreadyReported) {
      this.messageService.add({
        severity: 'success',
        summary: this.t.translate('bookdrop.fileReview.toast.importCompleteSummary'),
        detail: this.t.translate('bookdrop.fileReview.toast.importCompleteDetail'),
      });
    }

    this.dialogLauncherService.openBookdropFinalizeResultDialog(result);

    const failedIds = new Set(result.results
      .filter(r => !r.success && r.fileId != null)
      .map(r => r.fileId!));
    const successfulIds = new Set(result.results
      .filter(r => r.success && r.fileId != null)
      .map(r => r.fileId!));

    successfulIds.forEach(id => delete this.fileUiCache[id]);
    this.bookdropFileService.refresh();
    this.selectAllAcrossPages = false;
    this.excludedFiles.clear();

    if (completionAlreadyReported) {
      this.loadPage(this.currentPage);
      return;
    }

    failedIds.forEach(id => {
      const failedFile = this.fileUiCache[id];
      if (failedFile) failedFile.selected = true;
    });
    this.loadPage(this.currentPage);
  }

  private recoverFinalizeResult(progressId: string): void {
    if (this.finalizeResultRecoveryStarted) return;
    this.finalizeResultRecoveryStarted = true;
    this.bookdropService.getFinalizeResult(progressId).subscribe({
      next: result => this.handleFinalizeResult(result, true),
      error: () => {
        this.stopProgress();
        this.bookdropFileService.refresh();
        this.loadPage(this.currentPage);
        this.messageService.add({
          severity: 'warn',
          summary: this.t.translate('bookdrop.fileReview.finalizeProgress.completedSummary'),
          detail: this.t.translate('bookdrop.fileReview.finalizeProgress.resultsUnavailable'),
        });
      },
    });
  }

  private startProgress(action: 'delete' | 'finalize', total: number): string {
    const progressId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.saving = true;
    this.processingAction = action;
    this.progressPollingError = false;
    this.progressCompletionHandled = false;
    this.finalizeRequestFailed = false;
    this.finalizeResultRecoveryStarted = false;
    this.activeProgressId = progressId;
    this.finalizeProgress = {phase: action === 'delete' ? 'Preparing deletion' : 'Preparing import', processed: 0, total, succeeded: 0, failed: 0, complete: false, updatedAt: new Date().toISOString()};
    this.finalizeProgressPolling?.unsubscribe();
    this.finalizeProgressPolling = timer(0, 700).pipe(
      exhaustMap(() => this.bookdropService.getFinalizeProgress(progressId).pipe(
        catchError(() => {
          this.progressPollingError = true;
          this.changeDetector.markForCheck();
          return of(null);
        }),
      )),
      takeWhile(progress => !progress?.complete, true),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(progress => {
      if (progress) {
        this.finalizeProgress = progress;
        this.progressPollingError = false;
        this.changeDetector.markForCheck();
        if (progress.complete && this.processingAction === 'finalize' && !this.progressCompletionHandled) {
          this.progressCompletionHandled = true;
          this.finalizeProgressPolling?.unsubscribe();
          this.messageService.add({
            severity: progress.failed > 0 ? 'warn' : 'success',
            summary: this.t.translate('finalizeProgress.completedSummary'),
            detail: this.t.translate('finalizeProgress.completedDetail', {
              succeeded: progress.succeeded,
              failed: progress.failed,
            }),
          });
          if (this.finalizeRequestFailed) this.recoverFinalizeResult(progressId);
          this.changeDetector.markForCheck();
        }
      }
    });
    return progressId;
  }

  private stopProgress(): void {
    this.saving = false;
    this.processingAction = null;
    this.progressPollingError = false;
    this.progressCompletionHandled = false;
    this.finalizeRequestFailed = false;
    this.finalizeResultRecoveryStarted = false;
    this.activeProgressId = undefined;
    this.finalizeProgressPolling?.unsubscribe();
    this.finalizeProgress = null;
    this.changeDetector.markForCheck();
  }

  private createMetadataForm(original: BookMetadata | undefined, bookdropFileId: number): FormGroup {
    return new FormGroup({
      title: new FormControl(original?.title ?? ''),
      subtitle: new FormControl(original?.subtitle ?? ''),
      authors: new FormControl([...(original?.authors ?? [])].sort()),
      categories: new FormControl([...(original?.categories ?? [])].sort()),
      moods: new FormControl([...(original?.moods ?? [])].sort()),
      tags: new FormControl([...(original?.tags ?? [])].sort()),
      publisher: new FormControl(original?.publisher ?? ''),
      publishedDate: new FormControl(original?.publishedDate ?? ''),
      isbn10: new FormControl(original?.isbn10 ?? ''),
      isbn13: new FormControl(original?.isbn13 ?? ''),
      description: new FormControl(original?.description ?? ''),
      pageCount: new FormControl(original?.pageCount ?? ''),
      language: new FormControl(original?.language ?? ''),
      seriesName: new FormControl(original?.seriesName ?? ''),
      seriesNumber: new FormControl(original?.seriesNumber ?? ''),
      seriesTotal: new FormControl(original?.seriesTotal ?? ''),
      thumbnailUrl: new FormControl(this.urlHelper.getBookdropCoverUrl(bookdropFileId)),
      ...Object.fromEntries(this.providerFields.fields().map(field => [field.name, new FormControl(original?.[field.name] ?? '')])),
    });
  }

  private createFileUI(file: BookdropFile): BookdropFileUI {
    const metadataForm = this.createMetadataForm(file.originalMetadata, file.id);
    return {
      file,
      selected: false,
      showDetails: false,
      selectedLibraryId: null,
      selectedPathId: null,
      availablePaths: [],
      metadataForm,
      copiedFields: {},
      savedFields: {}
    };
  }

  rescanBookdrop() {
    this.bookdropService.rescan().subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('bookdrop.fileReview.toast.rescanTriggeredSummary'),
          detail: this.t.translate('bookdrop.fileReview.toast.rescanTriggeredDetail'),
        });
      },
      error: (err) => {
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('bookdrop.fileReview.toast.rescanFailedSummary'),
          detail: this.t.translate('bookdrop.fileReview.toast.rescanFailedDetail'),
        });
        console.error(err);
      }
    });
  }

  openBulkEditDialog(): void {
    const selectedFiles = this.getSelectedFiles();
    const totalCount = this.selectAllAcrossPages
      ? this.totalRecords - this.excludedFiles.size
      : selectedFiles.length;

    if (totalCount === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: this.t.translate('bookdrop.fileReview.toast.noFilesSelectedSummary'),
        detail: this.t.translate('bookdrop.fileReview.toast.noFilesBulkEditDetail'),
      });
      return;
    }

    const dialogRef = this.dialogLauncherService.openDialog(BookdropBulkEditDialogComponent, {
      header: this.t.translate('bookdrop.fileReview.toast.bulkEditDialogHeader', {count: totalCount}),
      width: '600px',
      modal: true,
      closable: true,
      data: {fileCount: totalCount},
    });

    dialogRef?.onClose.pipe(take(1)).subscribe((result: BulkEditResult | null) => {
      if (result) {
        this.applyBulkMetadataViaBackend(result);
      }
    });
  }

  openPatternExtractDialog(): void {
    const selectedFiles = this.getSelectedFiles();
    const totalCount = this.selectAllAcrossPages
      ? this.totalRecords - this.excludedFiles.size
      : selectedFiles.length;

    if (totalCount === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: this.t.translate('bookdrop.fileReview.toast.noFilesSelectedSummary'),
        detail: this.t.translate('bookdrop.fileReview.toast.noFilesExtractDetail'),
      });
      return;
    }

    const sampleFiles = selectedFiles.slice(0, 5).map(f => f.file.fileName);
    const selectedIds = selectedFiles.map(f => f.file.id);

    const dialogRef = this.dialogLauncherService.openDialog(BookdropPatternExtractDialogComponent, {
      header: this.t.translate('bookdrop.fileReview.toast.extractMetadataDialogHeader'),
      width: '700px',
      modal: true,
      closable: true,
      data: {
        sampleFiles,
        fileCount: totalCount,
        selectAll: this.selectAllAcrossPages,
        excludedIds: Array.from(this.excludedFiles),
        selectedIds,
      },
    });

    dialogRef?.onClose.pipe(take(1)).subscribe((result: { results: FileExtractionResult[] } | null) => {
      if (result?.results) {
        this.applyExtractedMetadata(result.results);
      }
    });
  }

  private getSelectedFiles(): BookdropFileUI[] {
    return Object.values(this.fileUiCache).filter(file => {
      if (this.selectAllAcrossPages) {
        return !this.excludedFiles.has(file.file.id);
      }
      return file.selected;
    });
  }

  private async applyBulkMetadataViaBackend(result: BulkEditResult): Promise<void> {
    if (this.selectAllAcrossPages) {
      try {
        await this.loadAllPagesIntoCache();
      } catch (err) {
        console.error('Error loading pages into cache:', err);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('bookdrop.fileReview.toast.bulkEditFailedSummary'),
          detail: this.t.translate('bookdrop.fileReview.toast.bulkEditCacheFailedDetail'),
        });
        return;
      }
    }

    const selectedFiles = this.getSelectedFiles();
    const selectedIds = selectedFiles.map(f => f.file.id);

    this.applyBulkMetadataToUI(result, selectedFiles);

    const enabledFieldsArray = Array.from(result.enabledFields);

    const payload: BackendBulkEditRequest = {
      fields: result.fields,
      enabledFields: enabledFieldsArray,
      mergeArrays: result.mergeArrays,
      selectAll: this.selectAllAcrossPages,
      excludedIds: this.selectAllAcrossPages ? Array.from(this.excludedFiles) : undefined,
      selectedIds: !this.selectAllAcrossPages ? selectedIds : undefined,
    };

    this.bookdropService.bulkEditMetadata(payload).subscribe({
      next: (backendResult: BackendBulkEditResult) => {
        this.messageService.add({
          severity: 'success',
          summary: this.t.translate('bookdrop.fileReview.toast.bulkEditAppliedSummary'),
          detail: this.t.translate('bookdrop.fileReview.toast.bulkEditAppliedDetail', {success: backendResult.successfullyUpdated, total: backendResult.totalFiles}),
        });
      },
      error: (err) => {
        console.error('Error applying bulk edit:', err);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('bookdrop.fileReview.toast.bulkEditFailedSummary'),
          detail: this.t.translate('bookdrop.fileReview.toast.bulkEditFailedDetail'),
        });
      },
    });
  }

  private applyBulkMetadataToUI(result: BulkEditResult, selectedFiles: BookdropFileUI[]): void {
    selectedFiles.forEach(fileUi => {
      result.enabledFields.forEach(fieldName => {
        const value = result.fields[fieldName as keyof BookMetadata];
        if (value === undefined || value === null) {
          return;
        }

        if (Array.isArray(value) && value.length === 0) {
          return;
        }

        const control = fileUi.metadataForm.get(fieldName);
        if (!control) {
          return;
        }

        if (result.mergeArrays && Array.isArray(value)) {
          const currentValue = control.value || [];
          const merged = [...new Set([...currentValue, ...value])];
          control.setValue(merged);
        } else {
          control.setValue(value);
        }
      });
    });
  }

  private async applyExtractedMetadata(results: FileExtractionResult[]): Promise<void> {
    if (this.selectAllAcrossPages) {
      try {
        await this.loadAllPagesIntoCache();
      } catch (err) {
        console.error('Error loading pages into cache:', err);
        this.messageService.add({
          severity: 'error',
          summary: this.t.translate('bookdrop.fileReview.toast.patternExtractionCacheFailedSummary'),
          detail: this.t.translate('bookdrop.fileReview.toast.patternExtractionCacheFailedDetail'),
        });
        return;
      }
    }

    let appliedCount = 0;

    results.forEach(result => {
      if (!result.success || !result.extractedMetadata) {
        return;
      }

      const fileUi = this.fileUiCache[result.fileId];
      if (!fileUi) {
        return;
      }

      Object.entries(result.extractedMetadata).forEach(([key, value]) => {
        if (value === null || value === undefined) {
          return;
        }

        const control = fileUi.metadataForm.get(key);
        if (control) {
          control.setValue(value);
        }
      });

      appliedCount++;
    });

    this.messageService.add({
      severity: 'success',
      summary: this.t.translate('bookdrop.fileReview.toast.patternExtractionAppliedSummary'),
      detail: this.t.translate('bookdrop.fileReview.toast.patternExtractionAppliedDetail', {count: appliedCount}),
    });
  }
}
