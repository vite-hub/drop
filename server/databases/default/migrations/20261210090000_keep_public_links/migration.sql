UPDATE `drops` SET `public_until` = NULL WHERE `lifetime` = 'keep' AND `public_until` IS NOT NULL;
