WITH field_controls(model_code, field_code, form_control) AS (
    VALUES
        ('iotProduct', 'image', 'image-upload'),
        ('iotDevice', 'image', 'image-upload'),
        ('iotDevice', 'address', 'map')
)
UPDATE lowcode_field field
SET form_control = controls.form_control,
    update_time = TIMESTAMP '2026-09-04 10:20:00'
FROM lowcode_model model, field_controls controls
WHERE field.model_id = model.id
  AND model.model_code = controls.model_code
  AND field.field_code = controls.field_code;

UPDATE lowcode_model
SET update_time = TIMESTAMP '2026-09-04 10:20:00',
    version = version + 1
WHERE model_code IN ('iotProduct', 'iotDevice');
