WITH normalized_dto AS (
    SELECT dto.id,
           JSONB_AGG(item.field ORDER BY item.field_index) AS fields
    FROM lowcode_dto dto
    CROSS JOIN LATERAL JSONB_ARRAY_ELEMENTS(dto.fields)
        WITH ORDINALITY AS item(field, field_index)
    WHERE dto.dto_code = 'stagedSingleUpload'
      AND item.field ->> 'name' <> 'form'
    GROUP BY dto.id
)
UPDATE lowcode_dto dto
SET fields = normalized.fields,
    version = dto.version + 1,
    update_time = TIMESTAMP '2026-08-25 15:23:00'
FROM normalized_dto normalized
WHERE dto.id = normalized.id
  AND dto.fields IS DISTINCT FROM normalized.fields;
