package org.booklore.model.dto.response;

import org.booklore.model.dto.BookMetadata;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class BookdropFileResult {
    private Long fileId;
    private String fileName;
    private boolean success;
    private String message;
    private boolean conflict;
    private String targetFileName;
    private Long incomingSizeBytes;
    private Long targetSizeBytes;
    private Long libraryId;
    private Long pathId;
    private BookMetadata metadata;
}
