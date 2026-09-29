-- The IoT aggregate menu was left disabled by the legacy status migration even though its
-- descendants and role grants were restored. The authorization tree requires every ancestor
-- to be enabled, so keep only the root entry normalized without changing independently
-- disabled business menus.
UPDATE "system_menu"
SET "status" = 1,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4000
  AND "path" = '/iot'
  AND "parent_id" = 0;
