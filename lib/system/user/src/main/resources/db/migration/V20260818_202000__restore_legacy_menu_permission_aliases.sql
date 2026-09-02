WITH legacy_permission("id", "permission") AS (
    VALUES
        (1013, 'system:menu:query'),
        (1014, 'system:menu:create'),
        (1015, 'system:menu:update'),
        (1016, 'system:menu:delete')
)
UPDATE "system_menu" AS menu
SET "permission" = concat_ws(E'\n', NULLIF(btrim(menu."permission"), ''), legacy_permission."permission")
FROM legacy_permission
WHERE menu."id" = legacy_permission."id"
  AND position(
      E'\n' || legacy_permission."permission" || E'\n'
      IN E'\n' || COALESCE(menu."permission", '') || E'\n'
  ) = 0;
