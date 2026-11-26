-- 协议管理（元数据迁移 20261016.120000 / 20261016.140000）要求 iot_protocol 增加
-- 术语与分类列，并新建协议术语字段表 iot_protocol_field。
-- 这两条元数据迁移当时只应用到了元数据库，业务库 DDL 未随源码入库，
-- 导致按元数据生成的实体在运行期查询缺列。此处按元数据幂等补齐。
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "builtin" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "protocol_category" TEXT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "bounded_context" TEXT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "communication_model" TEXT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "point_term" TEXT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "address_term" TEXT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "description" TEXT;

CREATE TABLE IF NOT EXISTS "iot_protocol_field" (
    "id" BIGINT NOT NULL,
    "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "updater" BIGINT,
    "creator" BIGINT,
    "deleted" INTEGER DEFAULT 0,
    "protocol_id" BIGINT NOT NULL,
    "field_group" TEXT NOT NULL,
    "field_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "term" TEXT,
    "data_type" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT FALSE,
    "default_value" TEXT,
    "value_range" TEXT,
    "how_to_fill" TEXT,
    "pitfall" TEXT,
    "sort_no" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "pk_iot_protocol_field" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_iot_protocol_field_protocol_id" ON "iot_protocol_field" ("protocol_id");
