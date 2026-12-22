-- One-time upgrade for the original dedicated service identity only.
-- Run in batch mode, aborting on SQL errors, with the old importer stopped.
START TRANSACTION;
DELIMITER //
BEGIN NOT ATOMIC
    UPDATE users u JOIN user_permissions p ON p.user_id=u.id
       SET u.username='grimmory-importer', u.name='Grimmory Importer',
           u.password_hash=CONCAT('!importer:', SUBSTRING(u.password_hash, LENGTH('!calibre:') + 1))
     WHERE BINARY u.username='calibre-importer' AND u.provisioning_method='REMOTE'
       AND u.oidc_subject IS NULL AND p.permission_admin=0
       AND BINARY u.password_hash REGEXP '^!calibre:[0-9a-f]{64}$';
    IF ROW_COUNT() <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Expected one dedicated legacy importer';
    END IF;
END//
DELIMITER ;
COMMIT;
