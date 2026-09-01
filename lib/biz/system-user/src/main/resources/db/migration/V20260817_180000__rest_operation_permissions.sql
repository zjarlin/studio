WITH legacy_permission AS (
    SELECT
        "id",
        split_part("permission", ':', 1) AS domain_name,
        split_part("permission", ':', 2) AS resource_name,
        split_part("permission", ':', 3) AS action_name,
        CASE
            WHEN split_part("permission", ':', 3) IN (
                'download', 'export', 'list', 'page', 'preview', 'qr-code', 'query', 'visit'
            )
                OR split_part("permission", ':', 3) LIKE '%-query'
                OR split_part("permission", ':', 3) LIKE 'get-%'
                THEN 'GET'
            WHEN split_part("permission", ':', 3) LIKE 'delete%'
                THEN 'DELETE'
            WHEN split_part("permission", ':', 3) IN (
                'agree', 'audit', 'clean', 'close', 'disagree', 'distribute',
                'pick-up', 'receive', 'refund', 'use'
            )
                OR split_part("permission", ':', 3) LIKE 'cancel%'
                OR split_part("permission", ':', 3) LIKE 'clear-%'
                OR split_part("permission", ':', 3) LIKE 'update%'
                THEN 'PUT'
            ELSE 'POST'
        END AS http_method
    FROM "system_menu"
    WHERE "permission" ~ '^[a-z][a-z0-9-]*:[a-z0-9-]+:[a-z0-9-]+$'
)
UPDATE "system_menu" AS menu
SET "permission" = CASE
    WHEN legacy_permission.domain_name = 'system'
        AND legacy_permission.resource_name = 'dict'
        THEN legacy_permission.http_method || ':/system/dict-type/**' || E'\n'
            || legacy_permission.http_method || ':/system/dict-data/**'
    ELSE legacy_permission.http_method || ':/'
        || legacy_permission.domain_name || '/'
        || legacy_permission.resource_name || '/**'
END
FROM legacy_permission
WHERE menu."id" = legacy_permission."id";

COMMENT ON COLUMN "system_menu"."permission" IS
    'REST operation permissions, one METHOD:/path or METHOD:/resource/** value per line.';
