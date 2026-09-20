DO $$
BEGIN
    IF to_regclass('system_user_dept') IS NOT NULL THEN
        DELETE FROM "system_user_dept";
    END IF;

    IF to_regclass('system_user_post') IS NOT NULL THEN
        DELETE FROM "system_user_post";
    END IF;

    IF to_regclass('system_user_role') IS NOT NULL THEN
        DELETE FROM "system_user_role"
        WHERE "user_id" <> 1 OR "role_id" <> 1;
    END IF;

    IF to_regclass('system_user_ext') IS NOT NULL THEN
        DELETE FROM "system_user_ext"
        WHERE "user_id" IS DISTINCT FROM 1;
    END IF;

    IF to_regclass('system_users') IS NOT NULL THEN
        DELETE FROM "system_users"
        WHERE "id" <> 1;

        UPDATE "system_users"
        SET "username" = 'admin',
            "status" = 1
        WHERE "id" = 1;
    END IF;

    IF to_regclass('role_menu_mapping') IS NOT NULL THEN
        DELETE FROM "role_menu_mapping"
        WHERE "role_id" <> 1;
    END IF;

    IF to_regclass('system_role') IS NOT NULL THEN
        DELETE FROM "system_role"
        WHERE "id" <> 1;

        UPDATE "system_role"
        SET "code" = 'super_admin',
            "status" = 1
        WHERE "id" = 1;
    END IF;

    IF to_regclass('system_user_role') IS NOT NULL THEN
        INSERT INTO "system_user_role" ("user_id", "role_id")
        SELECT 1, 1
        WHERE EXISTS (SELECT 1 FROM "system_users" WHERE "id" = 1)
          AND EXISTS (SELECT 1 FROM "system_role" WHERE "id" = 1)
        ON CONFLICT DO NOTHING;
    END IF;
END
$$;
