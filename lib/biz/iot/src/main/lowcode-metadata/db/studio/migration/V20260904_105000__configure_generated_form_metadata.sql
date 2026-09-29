WITH field_controls(model_code, field_code, form_control) AS (
    VALUES
        ('iotProduct', 'icon', 'image-upload'),
        ('iotDevice', 'config', 'json-editor'),
        ('iotDevice', 'displayConfig', 'json-editor')
)
UPDATE lowcode_field field
SET form_control = controls.form_control,
    update_time = TIMESTAMP '2026-09-04 10:50:00'
FROM lowcode_model model, field_controls controls
WHERE field.model_id = model.id
  AND model.model_code = controls.model_code
  AND field.field_code = controls.field_code;

WITH form_required(model_code, field_codes) AS (
    VALUES
        ('iotProduct', '["name","categoryId"]'::JSONB),
        ('iotDevice', '["name","deviceKey","productId","projectId"]'::JSONB),
        ('iotProductCategory', '["name"]'::JSONB)
)
UPDATE lowcode_model model
SET route_config = JSONB_SET(model.route_config, '{formRequiredFields}', required.field_codes, TRUE),
    update_time = TIMESTAMP '2026-09-04 10:50:00',
    version = version + 1
FROM form_required required
WHERE model.model_code = required.model_code
  AND model.route_config IS NOT NULL;
