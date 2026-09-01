UPDATE lowcode_field field
SET label = '用户信息',
    update_time = TIMESTAMP '2026-08-25 12:07:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'oauth2AccessToken'
  AND field.field_code = 'userInfo'
  AND field.label IS DISTINCT FROM '用户信息';
