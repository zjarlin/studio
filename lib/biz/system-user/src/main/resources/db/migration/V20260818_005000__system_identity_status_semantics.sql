UPDATE "system_users"
SET "status" = CASE "status"
    WHEN 0 THEN 1
    WHEN 1 THEN 0
    ELSE "status"
END;

UPDATE "system_role"
SET "status" = CASE "status"
    WHEN 0 THEN 1
    WHEN 1 THEN 0
    ELSE "status"
END;

UPDATE "system_dept"
SET "status" = CASE "status"
    WHEN 0 THEN 1
    WHEN 1 THEN 0
    ELSE "status"
END;
