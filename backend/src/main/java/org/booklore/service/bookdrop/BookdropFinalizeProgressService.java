package org.booklore.service.bookdrop;

import org.booklore.model.dto.response.BookdropFinalizeResult;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class BookdropFinalizeProgressService {
    public record Progress(String phase, int processed, int total, int succeeded, int failed, String currentFile, boolean complete, String updatedAt) {}

    private final ConcurrentHashMap<String, Progress> progress = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, BookdropFinalizeResult> results = new ConcurrentHashMap<>();
    private final ConcurrentLinkedQueue<String> resultIds = new ConcurrentLinkedQueue<>();
    private static final int MAX_STORED_RESULTS = 50;

    public void storeResult(String id, BookdropFinalizeResult result) {
        if (id != null && !id.isBlank() && result != null) {
            if (results.putIfAbsent(id, result) == null) resultIds.add(id);
            while (resultIds.size() > MAX_STORED_RESULTS) {
                String expiredId = resultIds.poll();
                if (expiredId != null) results.remove(expiredId);
            }
        }
    }

    public BookdropFinalizeResult getResult(String id) {
        return results.get(id);
    }

    public void update(String id, String phase, int processed, int total, int succeeded, int failed, String currentFile, boolean complete) {
        if (id == null || id.isBlank()) return;
        progress.put(id, new Progress(phase, processed, total, succeeded, failed, currentFile, complete, Instant.now().toString()));
    }

    public Progress get(String id) {
        return progress.get(id);
    }
}
