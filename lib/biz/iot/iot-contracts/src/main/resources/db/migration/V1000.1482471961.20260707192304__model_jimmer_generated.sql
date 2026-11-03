ALTER TABLE "iot_rule_engine_rule" DROP COLUMN IF EXISTS "rule_code";
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "image_file_ids" VARCHAR(255);
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "video_file_ids" VARCHAR(255);
COMMENT ON COLUMN "iot_malfunction"."image_file_ids" IS '上报图片文件编号 JSON。 ';
COMMENT ON COLUMN "iot_malfunction"."video_file_ids" IS '上报视频文件编号 JSON。 ';
