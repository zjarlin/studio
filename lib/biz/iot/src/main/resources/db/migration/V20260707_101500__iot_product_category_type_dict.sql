WITH dict_types(id, name, type, remark, owner_package) AS (
    VALUES
        (9400028, '产品分类类型', 'iot_product_category_type', 'IoT 产品分类类型字典', 'cn.iocoder.yudao.module.iot.product.enums')
)
INSERT INTO "system_dict_type" (
    "id",
    "name",
    "type",
    "status",
    "remark",
    "owner_package",
    "creator",
    "create_time",
    "updater",
    "update_time",
    "deleted",
    "deleted_time"
)
SELECT
    id,
    name,
    type,
    0,
    remark,
    owner_package,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0,
    NULL
FROM dict_types
ON CONFLICT ("type") DO UPDATE SET
    "name" = EXCLUDED."name",
    "remark" = EXCLUDED."remark",
    "owner_package" = EXCLUDED."owner_package",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_product_category_type', 'FOLDER', '文件夹', 10, 'primary'),
        ('iot_product_category_type', 'BRAND', '品牌', 20, 'success')
), numbered AS (
    SELECT
        9414000 + row_number() OVER (ORDER BY dict_type, sort, value) AS id,
        dict_type,
        value,
        label,
        sort,
        color_type
    FROM items
)
INSERT INTO "system_dict_data" (
    "id",
    "sort",
    "label",
    "value",
    "dict_type",
    "status",
    "color_type",
    "css_class",
    "remark",
    "creator",
    "create_time",
    "updater",
    "update_time",
    "deleted"
)
SELECT
    id,
    sort,
    label,
    value,
    dict_type,
    0,
    color_type,
    '',
    NULL,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
FROM numbered
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "color_type" = EXCLUDED."color_type",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

ALTER TABLE "iot_product_category"
    ALTER COLUMN "type" SET DEFAULT 'FOLDER';

UPDATE "iot_product_category"
SET "type" = 'FOLDER'
WHERE "type" IS NULL OR btrim("type") = '';
