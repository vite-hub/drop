-- The thread migration used 32 lowercase hex digits; live writes use hyphenated UUIDs.
UPDATE drop_pick_messages AS message
SET user_id = (
  SELECT min(pick.user_id)
  FROM drop_picks AS pick
  WHERE pick.drop_id = message.drop_id
    AND pick.question_id = message.question_id
    AND pick.version = message.version
    AND pick.at = message.at
    AND pick.text = message.body
    AND pick.voter <> ''
  HAVING count(*) = 1
)
WHERE message.user_id IS NULL
  AND message.agent IS NULL
  AND message.shared = 0
  AND length(message.id) = 32
  AND message.id NOT GLOB '*[^0-9a-f]*';
