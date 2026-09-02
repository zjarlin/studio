INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort", "parent_id",
    "path", "icon", "component", "component_name", "status", "visible", "keep_alive", "always_show"
) VALUES
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6200, 1, 1, '元数据管理', 'infra:metadata:query', 2, 2, 2, 'metadata', 'ep:collection', 'infra/metadata/index', 'InfraMetadata', 0, TRUE, TRUE, TRUE),
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6201, 1, 1, '元数据查询', 'infra:metadata:query', 3, 1, 6200, '', '', '', NULL, 0, TRUE, TRUE, TRUE),
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6202, 1, 1, '元数据新增', 'infra:metadata:create', 3, 2, 6200, '', '', '', NULL, 0, TRUE, TRUE, TRUE),
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6203, 1, 1, '元数据修改', 'infra:metadata:update', 3, 3, 6200, '', '', '', NULL, 0, TRUE, TRUE, TRUE),
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6204, 1, 1, '元数据删除', 'infra:metadata:delete', 3, 4, 6200, '', '', '', NULL, 0, TRUE, TRUE, TRUE),
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6205, 1, 1, '元数据校验', 'infra:metadata:validate', 3, 5, 6200, '', '', '', NULL, 0, TRUE, TRUE, TRUE),
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6206, 1, 1, '元数据预览', 'infra:metadata:preview', 3, 6, 6200, '', '', '', NULL, 0, TRUE, TRUE, TRUE),
    ('2026-07-13 00:00:00', '2026-07-13 00:00:00', 6207, 1, 1, '元数据下载', 'infra:metadata:download', 3, 7, 6200, '', '', '', NULL, 0, TRUE, TRUE, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT DISTINCT "role_id", "menu_id"
FROM (
    SELECT 1::bigint AS "role_id", "metadata_menu"."menu_id"
    FROM (VALUES (6200), (6201), (6202), (6203), (6204), (6205), (6206), (6207)) AS "metadata_menu"("menu_id")
    UNION ALL
    SELECT "codegen_role"."role_id", "metadata_menu"."menu_id"
    FROM (
        SELECT DISTINCT "role_id"
        FROM "role_menu_mapping"
        WHERE "menu_id" = 115
    ) AS "codegen_role"
    CROSS JOIN (VALUES (6200), (6201), (6202), (6203), (6204), (6205), (6206), (6207)) AS "metadata_menu"("menu_id")
) AS "role_metadata_menu"
ON CONFLICT DO NOTHING;
