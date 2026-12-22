package org.booklore.service.bookdrop;

import org.booklore.model.dto.BookMetadata;
import org.booklore.model.enums.MetadataProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

import static java.nio.charset.StandardCharsets.UTF_8;

@Component
class BookdropOpenLibraryLookup {
    private static final String SEARCH = "https://openlibrary.org/search.json";
    private static final String FIELDS = "key,title,author_name,editions,editions.key,editions.title,editions.isbn,editions.publisher";
    private static final Duration REQUEST_SPACING = Duration.ofSeconds(2);
    private final HttpClient http;
    private final ObjectMapper json;
    private final boolean enabled;
    private Instant retryAfter = Instant.EPOCH;
    private long lastRequestNs = System.nanoTime() - REQUEST_SPACING.toNanos();

    BookdropOpenLibraryLookup(HttpClient http, ObjectMapper json,
                              @Value("${bookdrop.metadata.open-library-fallback:false}") boolean enabled) {
        this.http = http;
        this.json = json;
        this.enabled = enabled;
    }

    boolean isEnabled() { return enabled; }

    // One API call per lookup. Only the operator's bounded, explicit Retry action uses this path.
    synchronized List<BookMetadata> lookup(String title, String author, String isbn) {
        if (!enabled) return List.of();
        if (Instant.now().isBefore(retryAfter)) throw new IllegalStateException("Open Library cooldown");
        if (isbn == null && (title.length() > 350 || author.length() > 200)) return List.of();
        String query = isbn == null
                ? "title=" + encode(title) + "&author=" + encode(author)
                : "q=" + encode("isbn:" + isbn);
        var uri = URI.create(SEARCH + "?" + query + "&limit=3&fields=" + encode(FIELDS));
        HttpRequest request = HttpRequest.newBuilder(uri)
                .header("User-Agent", "Grimmory (developers@grimmory.org)")
                .header("Accept", "application/json")
                .timeout(Duration.ofSeconds(10)).GET().build();
        try {
            long remaining = REQUEST_SPACING.toNanos() - (System.nanoTime() - lastRequestNs);
            if (remaining > 0) Thread.sleep(Duration.ofNanos(remaining));
            lastRequestNs = System.nanoTime();
            var response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() == 429 || response.statusCode() == 503) {
                retryAfter = cooldown(response.headers().firstValue("Retry-After").orElse(""));
            }
            if (response.statusCode() != 200) throw new IllegalStateException("Open Library HTTP " + response.statusCode());
            return candidates(json.readTree(response.body()), isbn);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Open Library interrupted", e);
        } catch (IOException e) {
            throw new IllegalStateException("Open Library I/O failed", e);
        }
    }

    private static Instant cooldown(String value) {
        Instant now = Instant.now();
        Instant fallback = now.plusSeconds(1800);
        try {
            return now.plusSeconds(Math.max(60, Long.parseLong(value)));
        } catch (RuntimeException ignored) {
            try {
                var parsed = ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
                return parsed.isAfter(now) ? parsed : fallback;
            } catch (RuntimeException invalid) {
                return fallback;
            }
        }
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, UTF_8);
    }

    static List<BookMetadata> candidates(JsonNode response, String isbn) {
        if (!response.path("docs").isArray()) throw new IllegalStateException("Invalid Open Library response");
        var result = new ArrayList<BookMetadata>();
        for (var work : response.path("docs")) {
            var authors = new ArrayList<String>();
            for (var author : work.path("author_name")) if (author.isString()) authors.add(author.asText());
            if (authors.isEmpty()) continue;
            if (isbn == null) {
                String key = work.path("key").asText();
                if (key.matches("/works/OL[0-9]+W")) {
                    result.add(BookMetadata.builder().provider(MetadataProvider.OpenLibrary)
                            .openlibraryId(key).title(work.path("title").asText()).authors(authors).build());
                }
            } else {
                for (var edition : work.path("editions").path("docs")) {
                    String key = edition.path("key").asText();
                    if (!key.matches("/books/OL[0-9]+M")) continue;
                    boolean exact = false;
                    for (var value : edition.path("isbn")) if (isbn.equals(value.asText())) exact = true;
                    if (!exact) continue;
                    var candidate = BookMetadata.builder().provider(MetadataProvider.OpenLibrary).openlibraryId(key)
                            .title(edition.path("title").asText()).authors(authors);
                    if (isbn.length() == 13) candidate.isbn13(isbn); else candidate.isbn10(isbn);
                    var publisher = edition.path("publisher").path(0);
                    if (publisher.isString()) candidate.publisher(publisher.asText());
                    result.add(candidate.build());
                }
            }
        }
        return result;
    }
}
