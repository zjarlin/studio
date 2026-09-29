-- 元数据管理页面已随低代码功能包提供。这里把既有预留菜单改为目录，并补齐模型、库、
-- DTO、字典、常量、函数、约定文件、契约与应用配置子页，同时授权超级管理员。
UPDATE "system_menu"
SET "name" = '低代码平台',
    "type" = 1,
    "path" = 'lowcode',
    "icon" = 'ep:magic-stick',
    "component" = NULL,
    "component_name" = NULL,
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 6200;

-- 原 6200 的按钮权限不再适用于目录，统一停用。
UPDATE "system_menu"
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "parent_id" = 6200
  AND "type" = 3;

WITH menu_seed(id, sort, path, name, component, component_name, permission) AS (
    VALUES
        (6210, 1, 'model', '模型管理', 'infra/metadata/index', 'InfraMetadata', 'infra:metadata:query'),
        (6211, 2, 'library', '库管理', 'infra/metadata/library/index', 'InfraMetadataLibrary', 'infra:metadata:query'),
        (6212, 3, 'dto', 'DTO 管理', 'infra/metadata/dto/index', 'InfraMetadataDto', 'infra:metadata:query'),
        (6213, 4, 'dictionary', '字典管理', 'infra/metadata/dictionary/index', 'InfraMetadataDictionary', 'infra:metadata:query'),
        (6214, 5, 'constant', '常量管理', 'infra/metadata/constant/index', 'InfraMetadataConstant', 'infra:metadata:query'),
        (6215, 6, 'function', '函数管理', 'infra/metadata/function/index', 'InfraMetadataFunction', 'infra:metadata:query'),
        (6216, 7, 'convention', '约定文件', 'infra/metadata/convention/index', 'InfraMetadataConvention', 'infra:metadata:query'),
        (6217, 8, 'contract', '契约管理', 'infra/metadata/contract/index', 'InfraMetadataContract', 'infra:metadata:query'),
        (6218, 9, 'application', '应用与流水线', 'infra/metadata/application/index', 'InfraMetadataApplication', 'infra:metadata:query'),
        (6219, 10, 'api-docs', '接口文档', 'infra/metadata/api-docs/index', 'InfraMetadataApiDocs', 'infra:metadata:query')
)
INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
    "parent_id", "path", "icon", "component", "component_name", "status", "visible",
    "keep_alive", "always_show"
)
SELECT
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, seed.id, 1, 1, seed.name, seed.permission, 2, seed.sort,
    6200, seed.path, '', seed.component, seed.component_name, 1, TRUE, TRUE, TRUE
FROM menu_seed seed
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "path" = EXCLUDED."path",
    "component" = EXCLUDED."component",
    "component_name" = EXCLUDED."component_name",
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP;

INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT role."id", menu."id"
FROM "system_role" role
CROSS JOIN "system_menu" menu
WHERE role."id" = 1
  AND menu."id" IN (6200, 6210, 6211, 6212, 6213, 6214, 6215, 6216, 6217, 6218, 6219)
ON CONFLICT DO NOTHING;
