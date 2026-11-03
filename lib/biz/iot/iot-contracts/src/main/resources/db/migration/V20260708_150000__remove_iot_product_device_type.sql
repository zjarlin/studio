ALTER TABLE "iot_product"
    DROP COLUMN IF EXISTS "device_type";


DELETE FROM "system_dict_data"
WHERE "dict_type" = 'iot_product_device_type';

DELETE FROM "system_dict_type"
WHERE "type" = 'iot_product_device_type';
