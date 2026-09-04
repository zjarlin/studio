WITH ranked_menu AS (
    SELECT
        menu."id",
        ROW_NUMBER() OVER (
            PARTITION BY menu."component"
            ORDER BY
                CASE WHEN menu."id" IN (4002, 4008, 4014) THEN 1 ELSE 0 END,
                CASE WHEN parent."path" = '/Equipment' THEN 0 ELSE 1 END,
                menu."id"
        ) AS position
    FROM "system_menu" menu
    LEFT JOIN "system_menu" parent ON parent."id" = menu."parent_id"
    WHERE menu."component" IN (
        'generated/IotProduct/index',
        'generated/IotDevice/index',
        'generated/IotProductCategory/index'
    )
), normalized_menu AS (
    UPDATE "system_menu" menu
    SET "status" = CASE WHEN ranked.position = 1 THEN 1 ELSE 0 END,
        "visible" = ranked.position = 1,
        "update_time" = TIMESTAMP '2026-09-04 11:10:00'
    FROM ranked_menu ranked
    WHERE menu."id" = ranked."id"
    RETURNING menu."id", menu."status", menu."visible"
)
INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT role."id", menu."id"
FROM "system_role" role
CROSS JOIN normalized_menu menu
WHERE role."id" IN (1, 155)
  AND menu."status" = 1
  AND menu."visible" = TRUE
ON CONFLICT DO NOTHING;
