package org.booklore.repository;


import org.booklore.model.entity.BookdropFileEntity;
import org.booklore.model.entity.BookdropFileEntity.Status;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BookdropFileRepository extends JpaRepository<BookdropFileEntity, Long> {

    Optional<BookdropFileEntity> findByFilePath(String filePath);

    Page<BookdropFileEntity> findAllByStatus(Status status, Pageable pageable);

    long countByStatus(Status status);

    interface RetrySource {
        String getOriginalMetadata();
        String getFetchedMetadata();
    }

    @Query("SELECT f.originalMetadata AS originalMetadata, f.fetchedMetadata AS fetchedMetadata FROM BookdropFileEntity f WHERE f.id = :id AND f.status = :status")
    Optional<RetrySource> readRetrySource(@Param("id") Long id, @Param("status") Status status);

    @Transactional
    @Modifying
    @Query("UPDATE BookdropFileEntity f SET f.fetchedMetadata = :candidate, f.updatedAt = CURRENT_TIMESTAMP " +
            "WHERE f.id = :id AND f.status = :status AND f.originalMetadata = :original AND f.fetchedMetadata IS NULL")
    int cacheRetryCandidate(@Param("id") Long id, @Param("status") Status status,
                            @Param("original") String original, @Param("candidate") String candidate);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM BookdropFileEntity f WHERE f.filePath LIKE CONCAT(:prefix, '%')")
    int deleteAllByFilePathStartingWith(@Param("prefix") String prefix);

    @Query("SELECT f.id FROM BookdropFileEntity f WHERE f.id NOT IN :excludedIds ORDER BY f.createdAt ASC, f.id ASC")
    List<Long> findAllExcludingIdsFlat(@Param("excludedIds") List<Long> excludedIds);

    @Query("SELECT f.id FROM BookdropFileEntity f ORDER BY f.createdAt ASC, f.id ASC")
    List<Long> findAllIds();

    @Query("SELECT f.filePath FROM BookdropFileEntity f WHERE f.filePath IN :filePaths")
    List<String> findAllFilePathsIn(@Param("filePaths") List<String> filePaths);
}
