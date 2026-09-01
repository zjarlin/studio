-- 设备分类不再承载拓扑类型。迁移可唯一推断的历史分类类型到设备节点类型。
WITH inferred_device_types AS (
    SELECT mapping.device_id,
           MIN(
               CASE LOWER(category.type)
                   WHEN 'substation' THEN 'substation'
                   WHEN 'low_voltage' THEN 'low_voltage'
                   WHEN 'switch' THEN 'switch'
                   WHEN 'cable' THEN 'cable'
                   WHEN 'cabinet' THEN 'cabinet'
                   WHEN 'tempering_furnace' THEN 'tempering_furnace'
                   WHEN 'homogeneous_furnace' THEN 'homogeneous_furnace'
                   WHEN 'autoclave' THEN 'autoclave'
               END
           ) AS node_type
    FROM device_category_mapping mapping
    JOIN iot_device device ON device.id = mapping.device_id
    JOIN iot_device_category category ON category.id = mapping.iot_device_category_do_id
    WHERE LOWER(COALESCE(device.node_type, 'device')) = 'device'
      AND LOWER(category.type) IN (
          'substation',
          'low_voltage',
          'switch',
          'cable',
          'cabinet',
          'tempering_furnace',
          'homogeneous_furnace',
          'autoclave'
      )
    GROUP BY mapping.device_id
    HAVING COUNT(DISTINCT LOWER(category.type)) = 1
)
UPDATE iot_device device
SET node_type = inferred.node_type
FROM inferred_device_types inferred
WHERE device.id = inferred.device_id;

UPDATE iot_device
SET node_type = CASE LOWER(COALESCE(node_type, 'device'))
    WHEN 'device' THEN 'DEVICE'
    WHEN 'substation' THEN 'substation'
    WHEN 'low_voltage' THEN 'low_voltage'
    WHEN 'switch' THEN 'switch'
    WHEN 'cable' THEN 'cable'
    WHEN 'cabinet' THEN 'cabinet'
    WHEN 'tempering_furnace' THEN 'tempering_furnace'
    WHEN 'homogeneous_furnace' THEN 'homogeneous_furnace'
    WHEN 'autoclave' THEN 'autoclave'
    ELSE node_type
END;

UPDATE iot_device_category SET node_type = 'DEVICE_CATEGORY';
UPDATE iot_product_category SET node_type = 'PRODUCT_CATEGORY';

ALTER TABLE iot_device_category
    ALTER COLUMN node_type SET DEFAULT 'DEVICE_CATEGORY',
    ALTER COLUMN node_type SET NOT NULL,
    DROP COLUMN IF EXISTS description,
    DROP COLUMN IF EXISTS create_time,
    DROP COLUMN IF EXISTS update_time,
    DROP COLUMN IF EXISTS updater,
    DROP COLUMN IF EXISTS creator,
    DROP COLUMN IF EXISTS deleted,
    DROP COLUMN IF EXISTS sort,
    DROP COLUMN IF EXISTS status,
    DROP COLUMN IF EXISTS parent_id,
    DROP COLUMN IF EXISTS type,
    DROP COLUMN IF EXISTS limit_current,
    DROP COLUMN IF EXISTS breadcrumb_ids,
    DROP COLUMN IF EXISTS breadcrumbs,
    DROP COLUMN IF EXISTS leaf_flag;

ALTER TABLE iot_product_category
    ALTER COLUMN node_type SET DEFAULT 'PRODUCT_CATEGORY',
    ALTER COLUMN node_type SET NOT NULL,
    DROP COLUMN IF EXISTS description,
    DROP COLUMN IF EXISTS create_time,
    DROP COLUMN IF EXISTS update_time,
    DROP COLUMN IF EXISTS updater,
    DROP COLUMN IF EXISTS creator,
    DROP COLUMN IF EXISTS deleted,
    DROP COLUMN IF EXISTS sort,
    DROP COLUMN IF EXISTS status,
    DROP COLUMN IF EXISTS tenant_id,
    DROP COLUMN IF EXISTS parent_id,
    DROP COLUMN IF EXISTS type,
    DROP COLUMN IF EXISTS dir_level;

DELETE FROM system_dict_data
WHERE dict_type IN ('iot_device_category_type', 'iot_product_category_type');

DELETE FROM system_dict_type
WHERE type IN ('iot_device_category_type', 'iot_product_category_type');

WITH dictionary(name, type, remark) AS (
    VALUES ('节点类型', 'node_type', '关系图节点类型；树是关系图的受限形态')
), prepared AS (
    SELECT COALESCE(
               (
                   SELECT existing.id
                   FROM system_dict_type existing
                   WHERE existing.type = dictionary.type
                   LIMIT 1
               ),
               (SELECT COALESCE(MAX(id), 0) + 1 FROM system_dict_type)
           ) AS id,
           name,
           type,
           remark
    FROM dictionary
)
INSERT INTO system_dict_type (
    id, name, type, status, remark, owner_package,
    creator, create_time, updater, update_time, deleted
)
SELECT id, name, type, 0, remark, NULL,
       NULL, CURRENT_TIMESTAMP, NULL, CURRENT_TIMESTAMP, 0
FROM prepared
ON CONFLICT (type) DO UPDATE SET
    name = EXCLUDED.name,
    status = EXCLUDED.status,
    remark = EXCLUDED.remark,
    deleted = EXCLUDED.deleted,
    update_time = CURRENT_TIMESTAMP;

WITH items(value, label, sort, color_type) AS (
    VALUES
        ('PROJECT', '项目', 10, 'primary'),
        ('PRODUCT_CATEGORY', '产品分类', 20, 'info'),
        ('PRODUCT', '产品', 30, 'success'),
        ('DEVICE_CATEGORY', '设备分类', 40, 'info'),
        ('DEVICE', '设备', 50, 'default'),
        ('substation', '变电站', 60, 'primary'),
        ('low_voltage', '低压受总', 70, 'warning'),
        ('switch', '刀闸', 80, 'danger'),
        ('cable', '电缆', 90, 'info'),
        ('cabinet', '变电柜', 100, 'success'),
        ('tempering_furnace', '钢化炉', 110, 'warning'),
        ('homogeneous_furnace', '均质炉', 120, 'warning'),
        ('autoclave', '高压釜', 130, 'danger')
), prepared AS (
    SELECT COALESCE(
               (
                   SELECT existing.id
                   FROM system_dict_data existing
                   WHERE existing.dict_type = 'node_type'
                     AND existing.value = items.value
                   LIMIT 1
               ),
               (SELECT COALESCE(MAX(id), 0) FROM system_dict_data) +
                   ROW_NUMBER() OVER (ORDER BY items.sort, items.value)
           ) AS id,
           items.value,
           items.label,
           items.sort,
           items.color_type
    FROM items
)
INSERT INTO system_dict_data (
    id, sort, label, value, dict_type, status, color_type, css_class, remark,
    creator, create_time, updater, update_time, deleted
)
SELECT id, sort, label, value, 'node_type', 0, color_type, '', NULL,
       NULL, CURRENT_TIMESTAMP, NULL, CURRENT_TIMESTAMP, 0
FROM prepared
ON CONFLICT (value, dict_type) DO UPDATE SET
    sort = EXCLUDED.sort,
    label = EXCLUDED.label,
    status = EXCLUDED.status,
    color_type = EXCLUDED.color_type,
    deleted = EXCLUDED.deleted,
    update_time = CURRENT_TIMESTAMP;

DELETE FROM system_dict_data
WHERE dict_type = 'node_type'
  AND value NOT IN (
      'PROJECT',
      'PRODUCT_CATEGORY',
      'PRODUCT',
      'DEVICE_CATEGORY',
      'DEVICE',
      'substation',
      'low_voltage',
      'switch',
      'cable',
      'cabinet',
      'tempering_furnace',
      'homogeneous_furnace',
      'autoclave'
  );

COMMENT ON COLUMN iot_device_category.node_type IS '固定为 DEVICE_CATEGORY。';
COMMENT ON COLUMN iot_product_category.node_type IS '固定为 PRODUCT_CATEGORY。';
