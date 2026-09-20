-- 与巡检路线元数据默认值保持一致，兼容旧运行实例和非 Jimmer 写入。
ALTER TABLE "iot_patrol_route"
    ALTER COLUMN "deleted" SET DEFAULT 0,
    ALTER COLUMN "status" SET DEFAULT 0;
