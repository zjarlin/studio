WITH legacy_permission("id", "permission") AS (
    VALUES
        (1009, 'system:role:create'),
        (1010, 'system:role:update'),
        (1011, 'system:role:delete'),
        (1012, 'system:role:export'),
        (1063, 'system:permission:assign-role-menu'),
        (1064, 'system:permission:assign-role-data-scope')
)
UPDATE "system_menu" AS menu
SET "permission" = concat_ws(E'\n', NULLIF(btrim(menu."permission"), ''), legacy_permission."permission")
FROM legacy_permission
WHERE menu."id" = legacy_permission."id"
  AND position(
      E'\n' || legacy_permission."permission" || E'\n'
      IN E'\n' || COALESCE(menu."permission", '') || E'\n'
  ) = 0;
