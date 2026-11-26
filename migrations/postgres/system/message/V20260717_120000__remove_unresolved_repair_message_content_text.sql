UPDATE "system_user_message"
SET "content" = REPLACE("content", '{{contentText}}', '')
WHERE "type" = 'repair'
  AND "content" LIKE '%{{contentText}}%';
