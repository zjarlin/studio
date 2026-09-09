UPDATE lowcode_field field
SET kotlin_type = 'String',
    update_time = TIMESTAMP '2026-09-06 09:40:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotTag'
  AND field.field_code IN ('tagValue', 'description');
