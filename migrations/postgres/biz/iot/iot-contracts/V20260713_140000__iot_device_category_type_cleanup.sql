-- 设备分类类型按字典 code 字符串保存；清理历史文件夹/品牌分类类型值，避免继续扩散无效分类枚举。
UPDATE "iot_device_category"
SET
    "type" = NULL,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" IN ('FOLDER', 'BRAND');

ALTER TABLE "iot_device_category" ALTER COLUMN "type" DROP DEFAULT;
COMMENT ON COLUMN "iot_device_category"."type" IS '设备分类类型字典 code。';

DELETE FROM "system_dict_data"
WHERE "dict_type" = 'iot_device_category_type'
  AND "value" IN ('FOLDER', 'BRAND');
