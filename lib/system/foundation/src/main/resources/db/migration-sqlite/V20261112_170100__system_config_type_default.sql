-- 与 PostgreSQL 的 V20261112_170100 保持一致：infra_config.type 默认 2（自定义）。
-- SQLite 不能给已有列补 DEFAULT，按「建新表 → 复制 → 改名」重建；
-- 该表没有声明索引、触发器或视图引用，列顺序与旧表一致即可。
CREATE TABLE infra_config_rebuild (
  "id" INTEGER NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" INTEGER,
  "creator" INTEGER,
  "category" TEXT NOT NULL,
  "config_key" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "remark" TEXT,
  "type" INTEGER NOT NULL DEFAULT 2,
  "visible" INTEGER NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
INSERT INTO infra_config_rebuild(id, create_time, update_time, updater, creator, category, config_key, name, remark, type, visible, value)
SELECT id, create_time, update_time, updater, creator, category, config_key, name, remark, type, visible, value
FROM infra_config;
DROP TABLE infra_config;
ALTER TABLE infra_config_rebuild RENAME TO infra_config;
