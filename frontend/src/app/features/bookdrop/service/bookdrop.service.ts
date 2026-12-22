import {inject, Service} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable} from 'rxjs';
import {BookMetadata} from '../../book/model/book.model';
import {API_CONFIG} from '../../../core/config/api-config';

export enum BookdropFileStatus {
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
}

export type MetadataRetryResult = 'MATCHED' | 'ALREADY_MATCHED' | 'INSUFFICIENT_IDENTITY' |
  'NO_MATCH' | 'REJECTED' | 'PROVIDER_UNAVAILABLE' | 'PROVIDER_ERROR' | 'BUSY' | 'CHANGED';

export interface BookdropFinalizePayload {
  progressId?: string;
  selectAll?: boolean;
  excludedIds?: number[];
  defaultLibraryId?: number;
  defaultPathId?: number;
  files?: {
    fileId: number;
    libraryId: number;
    pathId: number;
    metadata: BookMetadata;
  }[];
}

export interface BookdropFinalizeProgress {
  phase: string;
  processed: number;
  total: number;
  succeeded: number;
  failed: number;
  currentFile?: string;
  complete: boolean;
  updatedAt: string;
}

export interface BookdropFile {
  showDetails: boolean;
  id: number;
  fileName: string;
  filePath: string;
  fileSize: number;
  originalMetadata?: BookMetadata;
  fetchedMetadata?: BookMetadata;
  metadataMatchRejected?: boolean;
  metadataMatchMessage?: string;
  createdAt: string;
  updatedAt: string;
  status: BookdropFileStatus;
}

export interface BookdropFileResult {
  fileId?: number;
  fileName: string;
  success: boolean;
  message: string;
  conflict?: boolean;
  targetFileName?: string;
  incomingSizeBytes?: number;
  targetSizeBytes?: number;
  libraryId?: number;
  pathId?: number;
  metadata?: BookMetadata;
}

export type BookdropConflictAction = 'DELETE' | 'OVERWRITE' | 'COPY_ALONGSIDE';

export interface BookdropFinalizeResult {
  totalFiles: number;
  successfullyImported: number;
  failed: number;
  processedAt: string;
  results: BookdropFileResult[];
}

export interface Page<T> {
  content: T[];
  page: {
    totalElements: number;
    totalPages: number;
    number: number;
    size: number;
  };
}

export interface PatternExtractRequest {
  pattern: string;
  selectAll?: boolean;
  excludedIds?: number[];
  selectedIds?: number[];
  preview?: boolean;
}

export interface FileExtractionResult {
  fileId: number;
  fileName: string;
  success: boolean;
  extractedMetadata?: BookMetadata;
  errorMessage?: string;
}

export interface PatternExtractResult {
  totalFiles: number;
  successfullyExtracted: number;
  failed: number;
  results: FileExtractionResult[];
}

export interface BulkEditRequest {
  fields: Partial<BookMetadata>;
  enabledFields: string[];
  mergeArrays: boolean;
  selectAll?: boolean;
  excludedIds?: number[];
  selectedIds?: number[];
}

export interface BulkEditResult {
  totalFiles: number;
  successfullyUpdated: number;
  failed: number;
}

@Service()
export class BookdropService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_CONFIG.BASE_URL}/api/v1/bookdrop`;

  getPendingFiles(page: number = 0, size: number = 50): Observable<Page<BookdropFile>> {
    return this.http.get<Page<BookdropFile>>(`${this.url}/files?status=pending&page=${page}&size=${size}`);
  }

  retryMetadata(id: number): Observable<MetadataRetryResult> {
    return this.http.post<MetadataRetryResult>(`${this.url}/files/${id}/retry-metadata`, null);
  }

  finalizeImport(payload: BookdropFinalizePayload): Observable<BookdropFinalizeResult> {
    return this.http.post<BookdropFinalizeResult>(`${this.url}/imports/finalize`, payload);
  }

  resolveFinalizeConflicts(resolutions: {
    fileId: number;
    action: BookdropConflictAction;
    libraryId?: number;
    pathId?: number;
    metadata?: BookMetadata;
  }[], progressId?: string): Observable<BookdropFileResult[]> {
    return this.http.post<BookdropFileResult[]>(`${this.url}/imports/finalize/resolve`, {progressId, resolutions});
  }

  getFinalizeProgress(progressId: string): Observable<BookdropFinalizeProgress> {
    // Progress is mutable while an import runs. Give each poll a unique URL so
    // browser and reverse-proxy caches cannot keep returning an old snapshot.
    return this.http.get<BookdropFinalizeProgress>(`${this.url}/imports/finalize/${encodeURIComponent(progressId)}/progress?refresh=${Date.now()}`);
  }

  getFinalizeResult(progressId: string): Observable<BookdropFinalizeResult> {
    return this.http.get<BookdropFinalizeResult>(`${this.url}/imports/finalize/${encodeURIComponent(progressId)}/result?refresh=${Date.now()}`);
  }

  discardFiles(payload: { progressId?: string; selectAll: boolean; excludedIds?: number[]; selectedIds?: number[] }): Observable<void> {
    return this.http.post<void>(`${this.url}/files/discard`, payload);
  }

  rescan(): Observable<void> {
    return this.http.post<void>(`${this.url}/rescan`, {});
  }

  extractFromPattern(payload: PatternExtractRequest): Observable<PatternExtractResult> {
    return this.http.post<PatternExtractResult>(`${this.url}/files/extract-pattern`, payload);
  }

  bulkEditMetadata(payload: BulkEditRequest): Observable<BulkEditResult> {
    return this.http.post<BulkEditResult>(`${this.url}/files/bulk-edit`, payload);
  }
}
