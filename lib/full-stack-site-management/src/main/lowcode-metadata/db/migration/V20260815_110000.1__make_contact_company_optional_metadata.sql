UPDATE lowcode_field
SET required = false,
    update_time = TIMESTAMP '2026-08-15 11:00:00'
WHERE model_id = (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'contactLead'
)
  AND field_code = 'company';
