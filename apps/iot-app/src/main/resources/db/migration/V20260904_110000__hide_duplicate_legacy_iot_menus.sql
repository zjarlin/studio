UPDATE "system_menu" legacy
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = TIMESTAMP '2026-09-04 11:00:00'
WHERE legacy."id" IN (4002, 4008, 4014)
  AND EXISTS (
      SELECT 1
      FROM "system_menu" generated
      WHERE generated."component" = legacy."component"
        AND generated."id" <> legacy."id"
        AND generated."status" = 1
        AND generated."visible" = TRUE
  );
