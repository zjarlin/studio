-- 推送人的手机号/邮箱改为选填（同 PostgreSQL 的 V20261112_090000）。
-- SQLite 不能 DROP NOT NULL，按「建新表 → 复制 → 改名」重建；该表没有声明索引、
-- 也没有触发器或视图引用，只需保证列顺序与旧表一致，其余迁移/生成代码不受影响。
CREATE TABLE iot_push_recipient_rebuild (
  "id" INTEGER NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" INTEGER,
  "creator" INTEGER,
  "tenant_id" INTEGER,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "status" INTEGER NOT NULL DEFAULT 1,
  "name" TEXT NOT NULL,
  "email" TEXT,
  "mobile" TEXT,
  PRIMARY KEY ("id")
);
INSERT INTO iot_push_recipient_rebuild(id, create_time, update_time, updater, creator, tenant_id, deleted, status, name, email, mobile)
SELECT id, create_time, update_time, updater, creator, tenant_id, deleted, status, name, email, mobile
FROM iot_push_recipient;
DROP TABLE iot_push_recipient;
ALTER TABLE iot_push_recipient_rebuild RENAME TO iot_push_recipient;
