package org.booklore.service.bookdrop;

import org.booklore.model.dto.BookMetadata;
import org.booklore.repository.BookdropFileRepository;
import org.booklore.service.metadata.parser.GoogleParser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.booklore.model.entity.BookdropFileEntity.Status.PENDING_REVIEW;
import static org.booklore.service.bookdrop.BookdropMetadataRetryService.Result.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class BookdropMetadataRetryServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final BookdropFileRepository rows = mock(BookdropFileRepository.class);
    private final GoogleParser google = mock(GoogleParser.class);
    private final BookdropOpenLibraryLookup open = mock(BookdropOpenLibraryLookup.class);
    private final BookdropMetadataRetryService service = new BookdropMetadataRetryService(rows, json, google, open);

    private BookMetadata book(String title, String author, String isbn) {
        return BookMetadata.builder().title(title).authors(List.of(author)).isbn13(isbn).build();
    }

    private String source(BookMetadata original, String fetched) {
        var row = mock(BookdropFileRepository.RetrySource.class);
        var originalJson = json.writeValueAsString(original);
        when(row.getOriginalMetadata()).thenReturn(originalJson);
        when(row.getFetchedMetadata()).thenReturn(fetched);
        when(rows.readRetrySource(1L, PENDING_REVIEW)).thenReturn(Optional.of(row));
        return originalJson;
    }

    @BeforeEach
    void enabled() { when(google.isEnabled()).thenReturn(true); }

    @Test
    void cachesOnlyTheMatchingCandidate() {
        var original = source(book("Dune", "Frank Herbert", "9780441172719"), null);
        var candidate = book("Dune", "Frank Herbert", "9780441172719");
        when(google.retryBookdrop("Dune", "Frank Herbert", "9780441172719")).thenReturn(List.of(
                book("Dune", "Frank Herbert", "9780593099322"), candidate));
        when(rows.cacheRetryCandidate(1L, PENDING_REVIEW, original, json.writeValueAsString(candidate))).thenReturn(1);
        assertThat(service.retry(1L)).isEqualTo(MATCHED);
        verify(rows).cacheRetryCandidate(1L, PENDING_REVIEW, original, json.writeValueAsString(candidate));
        verify(open, never()).lookup(any(), any(), any());
    }

    @Test
    void existingCandidateIsNotReplaced() {
        source(book("Dune", "Frank Herbert", null), "{}");
        assertThat(service.retry(1L)).isEqualTo(ALREADY_MATCHED);
        verifyNoInteractions(google);
        neverWrites();
    }

    @Test
    void noEvidenceAndNoRemoteRequestForHashOrUnknown() {
        source(book("6000 01064e0848c9dfde5128c38515e2a494", "Unknown", null), null);
        assertThat(service.retry(1L)).isEqualTo(INSUFFICIENT_IDENTITY);
        source(book("Dune", "Unknown", "9780441172719"), null);
        assertThat(service.retry(1L)).isEqualTo(INSUFFICIENT_IDENTITY);
        verifyNoInteractions(google);
        neverWrites();
    }

    @Test
    void distinguishesNoResultsFromRejectedCandidatesAndProviderFailure() {
        source(book("Dune", "Frank Herbert", null), null);
        when(google.retryBookdrop("Dune", "Frank Herbert", null)).thenReturn(
                List.of(), List.of(book("Dune", "Other Author", null))).thenThrow(new IllegalStateException());
        assertThat(service.retry(1L)).isEqualTo(NO_MATCH);
        assertThat(service.retry(1L)).isEqualTo(REJECTED);
        assertThat(service.retry(1L)).isEqualTo(PROVIDER_ERROR);
        neverWrites();
    }

    @Test
    void changedRowIsNeverReinserted() {
        source(book("Dune", "Frank Herbert", null), null);
        when(google.retryBookdrop("Dune", "Frank Herbert", null)).thenReturn(List.of(book("Dune", "Frank Herbert", null)));
        assertThat(service.retry(1L)).isEqualTo(CHANGED);
        verify(rows).cacheRetryCandidate(eq(1L), eq(PENDING_REVIEW), anyString(), anyString());
    }

    @Test
    void triesOpenLibraryWhenGoogleThrottlesWithoutReplacingTheOriginal() {
        var original = source(book("Dune", "Frank Herbert", "9780441172719"), null);
        var candidate = book("Dune", "Frank Herbert", "9780441172719");
        when(google.retryBookdrop("Dune", "Frank Herbert", "9780441172719")).thenThrow(new IllegalStateException("cooldown"));
        when(open.isEnabled()).thenReturn(true);
        when(open.lookup("Dune", "Frank Herbert", "9780441172719")).thenReturn(List.of(candidate));
        when(rows.cacheRetryCandidate(1L, PENDING_REVIEW, original, json.writeValueAsString(candidate))).thenReturn(1);
        assertThat(service.retry(1L)).isEqualTo(MATCHED);
        verify(rows).cacheRetryCandidate(1L, PENDING_REVIEW, original, json.writeValueAsString(candidate));
    }

    @Test
    void rejectsWrongEditionAndWrongAuthorFromFallback() {
        source(book("Dune", "Frank Herbert", "9780441172719"), null);
        when(open.isEnabled()).thenReturn(true);
        when(open.lookup("Dune", "Frank Herbert", "9780441172719")).thenReturn(List.of(
                book("Dune", "Frank Herbert", "9780593099322"),
                book("Dune", "Other Author", "9780441172719")));
        assertThat(service.retry(1L)).isEqualTo(REJECTED);
        neverWrites();
    }

    @Test
    void openLibraryCanBeUsedWhenGoogleIsDisabled() {
        source(book("Dune", "Frank Herbert", null), null);
        when(google.isEnabled()).thenReturn(false);
        when(open.isEnabled()).thenReturn(true);
        when(open.lookup("Dune", "Frank Herbert", null)).thenReturn(List.of());
        assertThat(service.retry(1L)).isEqualTo(NO_MATCH);
        verify(google, never()).retryBookdrop(any(), any(), any());
        neverWrites();
    }

    private void neverWrites() {
        verify(rows, never()).cacheRetryCandidate(anyLong(), any(), anyString(), anyString());
    }
}
