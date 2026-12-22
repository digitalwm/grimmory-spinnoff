-- Supply @key_digest and @library_id on stdin. The input is a verifier only.
-- Run with a batch client that aborts on SQL errors. No persistent admin credentials.
START TRANSACTION;
DELIMITER //
BEGIN NOT ATOMIC
    IF @key_digest IS NULL OR @key_digest NOT REGEXP '^[0-9a-f]{64}$'
       OR NOT EXISTS (SELECT 1 FROM library WHERE id=@library_id)
       OR EXISTS (SELECT 1 FROM users WHERE username='grimmory-importer') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Check verifier, library and existing accounts';
    END IF;
    INSERT INTO users (username, name, password_hash, is_default_password, provisioning_method)
        VALUES ('grimmory-importer', 'Grimmory Importer', CONCAT('!importer:', @key_digest), 0, 'REMOTE');
    SET @importer_id = LAST_INSERT_ID();
    INSERT INTO user_permissions (user_id, permission_admin, permission_email_book, permission_edit_metadata,
        permission_delete_book, permission_access_task_manager, permission_bulk_auto_fetch_metadata)
        VALUES (@importer_id, 0, 0, 1, 1, 1, 1);
    INSERT INTO user_library_mapping (user_id,library_id) VALUES (@importer_id,@library_id);
    IF (SELECT COUNT(*) FROM user_permissions WHERE user_id=@importer_id AND permission_admin=0
        AND permission_edit_metadata=1 AND permission_delete_book=1 AND permission_email_book=0
        AND permission_access_task_manager=1 AND permission_bulk_auto_fetch_metadata=1) <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Importer permissions failed verification';
    END IF;
END//
DELIMITER ;
COMMIT;
