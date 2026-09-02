ALTER TABLE "system_dept"
    ADD COLUMN IF NOT EXISTS "leaf_flag" BOOLEAN;

UPDATE "system_dept" parent
SET "leaf_flag" = NOT EXISTS (
    SELECT 1
    FROM "system_dept" child
    WHERE child."parent_id" = parent."id"
)
WHERE parent."leaf_flag" IS NULL;

ALTER TABLE "system_dept" ALTER COLUMN "leaf_flag" SET NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "email" TYPE TEXT;
ALTER TABLE "system_dept" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "system_dept" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "phone" TYPE TEXT;
ALTER TABLE "system_dept" ALTER COLUMN "phone" DROP NOT NULL;

ALTER TABLE "system_menu" ALTER COLUMN "component" TYPE TEXT;
ALTER TABLE "system_menu" ALTER COLUMN "component" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "component_name" TYPE TEXT;
ALTER TABLE "system_menu" ALTER COLUMN "component_name" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "icon" TYPE TEXT;
ALTER TABLE "system_menu" ALTER COLUMN "icon" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "system_menu" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "path" TYPE TEXT;
ALTER TABLE "system_menu" ALTER COLUMN "path" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "permission" TYPE TEXT;
ALTER TABLE "system_menu" ALTER COLUMN "permission" DROP NOT NULL;

ALTER TABLE "system_role" ALTER COLUMN "code" TYPE TEXT;
ALTER TABLE "system_role" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "system_role" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "system_role" ALTER COLUMN "remark" DROP NOT NULL;

ALTER TABLE "system_users" ALTER COLUMN "avatar" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "avatar" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "detail_address" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "detail_address" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "email" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "id_card" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "id_card" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "login_ip" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "login_ip" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "mobile" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "mobile" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "nation" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "nation" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "native_place" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "native_place" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "nickname" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "nickname" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "password" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "password" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "realname" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "realname" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "sex" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "sex" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "username" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "username" SET NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "work_no" TYPE TEXT;
ALTER TABLE "system_users" ALTER COLUMN "work_no" DROP NOT NULL;
