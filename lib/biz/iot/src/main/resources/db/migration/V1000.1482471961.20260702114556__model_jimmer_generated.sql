ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "type" TEXT;
COMMENT ON COLUMN "iot_device_category"."type" IS '
 分类类型。
';
COMMENT ON COLUMN "iot_protocol"."protocol_type" IS '
 接入协议类型，参见 [cn.iocoder.yudao.module.iot.product.EnumIotProtocolType]。
';
