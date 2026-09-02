WITH legacy_permission AS (
    SELECT
        "id",
        replace(regexp_replace("permission", ':[^:]+$', ''), ':', '/') AS resource_path,
        regexp_replace("permission", '^.*:', '') AS action_name,
        CASE
            WHEN regexp_replace("permission", '^.*:', '') IN (
                'download', 'export', 'list', 'page', 'preview', 'qr-code', 'query', 'visit'
            )
                OR regexp_replace("permission", '^.*:', '') LIKE '%-query'
                OR regexp_replace("permission", '^.*:', '') LIKE 'get-%'
                THEN 'GET'
            WHEN regexp_replace("permission", '^.*:', '') LIKE 'delete%'
                THEN 'DELETE'
            WHEN regexp_replace("permission", '^.*:', '') IN (
                'agree', 'audit', 'clean', 'close', 'disagree', 'distribute',
                'pick-up', 'receive', 'refund', 'use'
            )
                OR regexp_replace("permission", '^.*:', '') LIKE 'cancel%'
                OR regexp_replace("permission", '^.*:', '') LIKE 'clear-%'
                OR regexp_replace("permission", '^.*:', '') LIKE 'update%'
                THEN 'PUT'
            ELSE 'POST'
        END AS http_method
    FROM "system_menu"
    WHERE "permission" ~ '^[a-z][a-z0-9-]*(:[a-z0-9-]+){2,}$'
)
UPDATE "system_menu" AS menu
SET "permission" = legacy_permission.http_method || ':/' || legacy_permission.resource_path || '/**'
FROM legacy_permission
WHERE menu."id" = legacy_permission."id";
