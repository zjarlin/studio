CREATE TABLE IF NOT EXISTS "system_user_dept" (
    "user_id" BIGINT NOT NULL,
    "dept_id" BIGINT NOT NULL,
    PRIMARY KEY ("user_id", "dept_id")
);

INSERT INTO "system_user_dept" ("user_id", "dept_id")
SELECT users."id", users."dept_id"
FROM "system_users" users
JOIN "system_dept" dept ON dept."id" = users."dept_id"
WHERE users."dept_id" IS NOT NULL
ON CONFLICT ("user_id", "dept_id") DO NOTHING;
