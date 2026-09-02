INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized, max_length, remark
)
SELECT
    -2026081820300,
    TIMESTAMP '2026-08-18 20:30:00',
    TIMESTAMP '2026-08-18 20:30:00',
    model.id,
    91,
    'contentSha256',
    '内容 SHA-256',
    'String',
    'content_sha256',
    false,
    false,
    false,
    'input',
    false,
    64,
    '文件内容的 SHA-256，用于后端幂等上传。'
FROM lowcode_model model
WHERE model.model_code = 'storedFile'
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control,
    serialized = EXCLUDED.serialized,
    max_length = EXCLUDED.max_length,
    remark = EXCLUDED.remark;
