package org.booklore.service.bookdrop;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.model.dto.BookMetadata;
import org.booklore.repository.BookdropFileRepository;
import org.booklore.service.metadata.MetadataIdentityMatcher;
import org.booklore.service.metadata.parser.GoogleParser;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.util.Objects;
import java.util.Set;
import java.util.Locale;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;

import static org.booklore.model.entity.BookdropFileEntity.Status.PENDING_REVIEW;

@Service
@RequiredArgsConstructor
@Slf4j
public class BookdropMetadataRetryService {
    public enum Result { MATCHED, ALREADY_MATCHED, INSUFFICIENT_IDENTITY, NO_MATCH, REJECTED, PROVIDER_UNAVAILABLE, PROVIDER_ERROR, BUSY, CHANGED }
    private static final Pattern HASH = Pattern.compile("(?i).*\\b[0-9a-f]{24,64}\\b.*");
    private static final Set<String> PLACEHOLDERS = Set.of("unknown", "untitled", "anonymous", "n/a", "none", "-");

    private final BookdropFileRepository repository;
    private final ObjectMapper objectMapper;
    private final GoogleParser google;
    private final Semaphore oneLookup = new Semaphore(1);

    // Keep provider I/O outside of any database transaction. Never write the original metadata or open the file.
    public Result retry(Long id) {
        var optional = repository.readRetrySource(id, PENDING_REVIEW);
        if (optional.isEmpty()) return Result.CHANGED;
        var source = optional.get();
        if (source.getFetchedMetadata() != null) return Result.ALREADY_MATCHED;
        var json = source.getOriginalMetadata();
        if (json == null) return Result.INSUFFICIENT_IDENTITY;
        BookMetadata original = objectMapper.readValue(json, BookMetadata.class);
        if (original == null || !usable(original.getTitle()) || original.getAuthors() == null) return Result.INSUFFICIENT_IDENTITY;
        String author = original.getAuthors().stream().filter(BookdropMetadataRetryService::usable).findFirst().orElse(null);
        if (author == null) return Result.INSUFFICIENT_IDENTITY;
        if (!google.isEnabled()) return Result.PROVIDER_UNAVAILABLE;
        if (!oneLookup.tryAcquire()) return Result.BUSY;

        try {
            var isbn = normalize(original.getIsbn13());
            if (isbn == null) isbn = normalize(original.getIsbn10());
            java.util.List<BookMetadata> candidates;
            try {
                candidates = google.retryBookdrop(original.getTitle(), author, isbn);
            } catch (RuntimeException e) {
                log.warn("BookDrop retry: Google Books request failed for row {} ({})", id, e.getClass().getSimpleName());
                return Result.PROVIDER_ERROR;
            }
            if (candidates.isEmpty()) return Result.NO_MATCH;
            var match = candidates.stream().filter(Objects::nonNull)
                    .filter(candidate -> MetadataIdentityMatcher.matches(original, candidate))
                    .filter(candidate -> !conflicts(original.getIsbn10(), candidate.getIsbn10()))
                    .filter(candidate -> !conflicts(original.getIsbn13(), candidate.getIsbn13()))
                    .findFirst();
            if (match.isEmpty()) return Result.REJECTED;
            return repository.cacheRetryCandidate(id, PENDING_REVIEW, json, objectMapper.writeValueAsString(match.get())) == 1
                    ? Result.MATCHED : Result.CHANGED;
        } finally {
            oneLookup.release();
        }
    }

    private static boolean usable(String value) {
        if (value == null || value.isBlank()) return false;
        String trimmed = value.strip();
        return !PLACEHOLDERS.contains(trimmed.toLowerCase(Locale.ROOT))
                && !HASH.matcher(trimmed).matches() && trimmed.codePoints().anyMatch(Character::isLetter);
    }

    private static String normalize(String value) {
        if (value == null) return null;
        String digits = value.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
        if (!digits.matches("[0-9]{9}[0-9X]|[0-9]{13}")) return null;
        int sum = 0;
        for (int i = 0; i < digits.length(); i++) {
            int number = digits.charAt(i) == 'X' ? 10 : digits.charAt(i) - '0';
            sum += number * (digits.length() == 10 ? 10 - i : (i % 2 == 0 ? 1 : 3));
        }
        return sum % (digits.length() == 10 ? 11 : 10) == 0 ? digits : null;
    }

    private static boolean conflicts(String first, String second) {
        var a = normalize(first);
        var b = normalize(second);
        return a != null && b != null && !a.equals(b);
    }
}
