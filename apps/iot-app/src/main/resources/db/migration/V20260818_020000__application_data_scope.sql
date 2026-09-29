-- 由应用编译器根据模块目录生成，限制宿主只保留已选择模块的数据。

DELETE FROM "system_dict_data" data
WHERE NOT (
    data."dict_type" = ANY (ARRAY['common_status', 'date_interval', 'terminal', 'user_type']::TEXT[])
    OR EXISTS (
        SELECT 1
        FROM unnest(ARRAY['infra_api_', 'infra_boolean_', 'infra_config_', 'infra_file_', 'infra_operate_', 'iot_', 'system_data_', 'system_login_', 'system_mail_', 'system_menu_', 'system_notice_', 'system_notify_', 'system_oauth2_', 'system_role_', 'system_sms_', 'system_social_', 'system_user_']::TEXT[]) prefix
        WHERE left(data."dict_type", length(prefix)) = prefix
    )
);

DELETE FROM "system_dict_type" type
WHERE NOT (
    type."type" = ANY (ARRAY['common_status', 'date_interval', 'terminal', 'user_type']::TEXT[])
    OR EXISTS (
        SELECT 1
        FROM unnest(ARRAY['infra_api_', 'infra_boolean_', 'infra_config_', 'infra_file_', 'infra_operate_', 'iot_', 'system_data_', 'system_login_', 'system_mail_', 'system_menu_', 'system_notice_', 'system_notify_', 'system_oauth2_', 'system_role_', 'system_sms_', 'system_social_', 'system_user_']::TEXT[]) prefix
        WHERE left(type."type", length(prefix)) = prefix
    )
);

CREATE TEMPORARY TABLE "application_retained_menu_ids" (
    "id" BIGINT PRIMARY KEY
) ON COMMIT DROP;

INSERT INTO "application_retained_menu_ids" ("id")
WITH RECURSIVE menu_paths AS (
    SELECT
        menu."id",
        menu."parent_id",
        CASE
            WHEN NULLIF(btrim(menu."path"), '') IS NULL THEN '/'
            ELSE '/' || trim(BOTH '/' FROM btrim(menu."path"))
        END AS full_path
    FROM "system_menu" menu
    WHERE menu."parent_id" IS NULL OR menu."parent_id" = 0

    UNION ALL

    SELECT
        child."id",
        child."parent_id",
        CASE
            WHEN NULLIF(btrim(child."path"), '') IS NULL THEN parent.full_path
            ELSE rtrim(parent.full_path, '/') || '/' || trim(BOTH '/' FROM btrim(child."path"))
        END AS full_path
    FROM "system_menu" child
    INNER JOIN menu_paths parent ON parent."id" = child."parent_id"
),
selected_menus AS (
    SELECT menu."id", menu."parent_id"
    FROM menu_paths menu
    WHERE EXISTS (
        SELECT 1
        FROM unnest(ARRAY['/infra/config', '/infra/file', '/infra/log', '/iot', '/system/area', '/system/dept', '/system/dict', '/system/log', '/system/menu', '/system/messages/mail', '/system/messages/notice', '/system/messages/notify', '/system/messages/sms', '/system/oauth2', '/system/post', '/system/role', '/system/social', '/system/tenant', '/system/user']::TEXT[]) prefix
        WHERE menu.full_path = prefix OR menu.full_path LIKE prefix || '/%'
    )
),
retained_menus("id", "parent_id") AS (
    SELECT selected."id", selected."parent_id"
    FROM selected_menus selected

    UNION

    SELECT parent."id", parent."parent_id"
    FROM menu_paths parent
    INNER JOIN retained_menus child ON child."parent_id" = parent."id"
)
SELECT retained."id"
FROM retained_menus retained;

DELETE FROM "role_menu_mapping" mapping
WHERE mapping."menu_id" NOT IN (SELECT retained."id" FROM "application_retained_menu_ids" retained);

DELETE FROM "system_menu" menu
WHERE menu."id" NOT IN (SELECT retained."id" FROM "application_retained_menu_ids" retained);

UPDATE "system_menu"
SET "status" = 1
WHERE "status" = 0;
