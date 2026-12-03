-- 0035 matched no note whose answer was saved again after the thread migration. Such a note takes the one
-- person who answered or wrote on its question. A deleted person's answer or message counts as another person.
UPDATE drop_pick_messages AS message
SET user_id = (
  SELECT min(person)
  FROM (
    SELECT coalesce(pick.user_id, '') AS person
    FROM drop_picks AS pick
    WHERE pick.drop_id = message.drop_id AND pick.question_id = message.question_id
    UNION
    SELECT coalesce(other.user_id, '')
    FROM drop_pick_messages AS other
    WHERE other.drop_id = message.drop_id
      AND other.question_id = message.question_id
      AND other.agent IS NULL
      AND (other.user_id IS NOT NULL OR length(other.id) <> 32)
  )
  HAVING count(*) = 1 AND min(person) <> ''
)
WHERE message.user_id IS NULL
  AND message.agent IS NULL
  AND message.shared = 0
  AND length(message.id) = 32
  AND message.id NOT GLOB '*[^0-9a-f]*';
