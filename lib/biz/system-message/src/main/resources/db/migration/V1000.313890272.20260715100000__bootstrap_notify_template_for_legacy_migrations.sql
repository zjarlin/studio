CREATE TABLE IF NOT EXISTS "system_notify_template" (
  "id" BIGINT NOT NULL,
  "code" VARCHAR(255),
  "content" VARCHAR(255),
  "name" VARCHAR(255),
  "nickname" VARCHAR(255),
  "remark" VARCHAR(255),
  "type" INTEGER,
  PRIMARY KEY ("id")
);
