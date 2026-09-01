UPDATE lowcode_field
SET label = '是否公开访问',
    remark = '是否允许通过公开内容接口访问。',
    update_time = TIMESTAMP '2026-08-18 18:52:00'
WHERE model_id = (
        SELECT id
        FROM lowcode_model
        WHERE model_code = 'storedFile'
    )
  AND field_code = 'publicAccess'
  AND (
      label IS DISTINCT FROM '是否公开访问'
      OR remark IS DISTINCT FROM '是否允许通过公开内容接口访问。'
  );
