package org.booklore.service.bookdrop;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class BookdropOpenLibraryLookupTest {
    private final ObjectMapper json = new ObjectMapper();
    private static final String RESPONSE = """
            {"docs":[{"key":"/works/OL893414W","title":"Dune","author_name":["Frank Herbert"],
              "editions":{"docs":[{"key":"/books/OL1M","title":"Dune","isbn":["9780593099322"]},
                {"key":"/books/OL24981555M","title":"Dune","isbn":["9780441172719"],"publisher":["Ace"]}]}}]}
            """;

    @Test
    void isbnLookupRequiresThatExactEdition() {
        var candidates = BookdropOpenLibraryLookup.candidates(json.readTree(RESPONSE), "9780441172719");
        assertThat(candidates).singleElement().satisfies(book -> {
            assertThat(book.getOpenlibraryId()).isEqualTo("/books/OL24981555M");
            assertThat(book.getPublisher()).isEqualTo("Ace");
            assertThat(book.getIsbn13()).isEqualTo("9780441172719");
            assertThat(book.getThumbnailUrl()).isNull();
        });
        assertThat(BookdropOpenLibraryLookup.candidates(json.readTree(RESPONSE), "9780141182803")).isEmpty();
    }

    @Test
    void titleLookupReturnsTheWorkWithoutBorrowingEditionFields() {
        assertThat(BookdropOpenLibraryLookup.candidates(json.readTree(RESPONSE), null)).singleElement().satisfies(book -> {
            assertThat(book.getOpenlibraryId()).isEqualTo("/works/OL893414W");
            assertThat(book.getIsbn13()).isNull();
            assertThat(book.getPublisher()).isNull();
        });
        assertThatThrownBy(() -> BookdropOpenLibraryLookup.candidates(json.readTree("{}"), null))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    @SuppressWarnings("unchecked")
    void rateLimitStopsSubsequentNetworkCalls() throws Exception {
        var http = mock(HttpClient.class);
        HttpResponse<byte[]> response = mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(429);
        when(response.headers()).thenReturn(HttpHeaders.of(Map.of("Retry-After", List.of("1800")), (k,v) -> true));
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class))).thenReturn(response);
        var lookup = new BookdropOpenLibraryLookup(http, json, true);
        assertThatThrownBy(() -> lookup.lookup("Dune", "Frank Herbert", "9780441172719")).hasMessage("Open Library HTTP 429");
        assertThatThrownBy(() -> lookup.lookup("Dune", "Frank Herbert", "9780441172719")).hasMessage("Open Library cooldown");
        verify(http, times(1)).send(argThat(req -> req.uri().getQuery().contains("isbn:9780441172719")), any());
    }
}
