WITH RECURSIVE `kept` (`id`) AS (
  SELECT `id` FROM `drops` WHERE `parent_id` IS NULL AND `lifetime` = 'keep'
  UNION ALL
  SELECT `child`.`id` FROM `drops` AS `child` JOIN `kept` ON `child`.`parent_id` = `kept`.`id`
)
UPDATE `drops` SET `public_until` = NULL
WHERE `id` IN (SELECT `id` FROM `kept`)
  AND `public_until` > cast(unixepoch('subsecond') * 1000 as integer);
