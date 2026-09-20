UPDATE "system_menu"
SET "path" = '/site',
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 960000
  AND "path" = 'site';
