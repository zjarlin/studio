CREATE TABLE IF NOT EXISTS "system_user_message" (
  "id" BIGINT NOT NULL,
  "content" VARCHAR(255),
  "read_status" BOOLEAN,
  "source_id" BIGINT,
  "source_name" VARCHAR(255),
  "source_type" VARCHAR(255),
  "time_text" VARCHAR(255),
  "title" VARCHAR(255),
  PRIMARY KEY ("id")
);
