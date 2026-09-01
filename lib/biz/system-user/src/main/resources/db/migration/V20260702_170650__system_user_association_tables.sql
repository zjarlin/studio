CREATE TABLE IF NOT EXISTS "system_user_role" (
  "user_id" BIGINT NOT NULL,
  "role_id" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "role_id")
);

CREATE TABLE IF NOT EXISTS "system_user_post" (
  "user_id" BIGINT NOT NULL,
  "post_id" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "post_id")
);
