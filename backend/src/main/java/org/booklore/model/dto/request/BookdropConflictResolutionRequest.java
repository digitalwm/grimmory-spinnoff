package org.booklore.model.dto.request;

import org.booklore.model.dto.BookMetadata;
import lombok.Data;

import java.util.List;

@Data
public class BookdropConflictResolutionRequest {
    private String progressId;
    private List<Resolution> resolutions;

    @Data
    public static class Resolution {
        private Long fileId;
        private Action action;
        private Long libraryId;
        private Long pathId;
        private BookMetadata metadata;
    }

    public enum Action {
        DELETE,
        OVERWRITE,
        COPY_ALONGSIDE
    }
}
