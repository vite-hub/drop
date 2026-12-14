-- The old role column cached an email allowlist and can include former admins.
UPDATE `user` SET `role` = 'member' WHERE `role` = 'admin';
