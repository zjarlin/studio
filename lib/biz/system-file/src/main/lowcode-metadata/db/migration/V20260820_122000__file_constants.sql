INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201220001, TIMESTAMP '2026-08-20 12:20:00', TIMESTAMP '2026-08-20 12:20:00',
    'fileConstants', 'site.addzero.biz.system.file', ':lib:biz:system-file',
    'FileConstants', '文件管理功能使用的业务常量。', 1
)
ON CONFLICT (group_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    feature_package_name = EXCLUDED.feature_package_name,
    target_module = EXCLUDED.target_module,
    object_name = EXCLUDED.object_name,
    description = EXCLUDED.description,
    status = EXCLUDED.status;

WITH item_data(order_no, constant_name, value_type, constant_value, description) AS (
    VALUES
        (10, 'STATUS_WAITING', 'STRING', 'WAITING', '文件等待上传。'),
        (20, 'STATUS_UPLOADING', 'STRING', 'UPLOADING', '文件正在上传。'),
        (30, 'STATUS_COMPLETED', 'STRING', 'COMPLETED', '文件上传已完成。'),
        (40, 'STATUS_FAILED', 'STRING', 'FAILED', '文件上传失败。'),
        (50, 'FILE_PATH_EXISTS', 'INT', '1001003000', '文件逻辑路径已存在时返回的业务错误码。'),
        (60, 'FILE_NOT_EXISTS', 'INT', '1001003001', '文件不存在时返回的业务错误码。')
), numbered AS (
    SELECT -202608201221000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:20:00', TIMESTAMP '2026-08-20 12:20:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'fileConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
