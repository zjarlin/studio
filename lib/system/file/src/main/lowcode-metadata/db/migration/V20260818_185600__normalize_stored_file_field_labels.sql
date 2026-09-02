WITH field_metadata(field_code, label, remark) AS (
    VALUES
        ('name', '文件名称', '文件名称。'),
        ('path', '文件逻辑路径', '文件逻辑路径。'),
        ('size', '文件大小', '文件大小，单位为字节。'),
        ('type', '文件 MIME 类型', '文件 MIME 类型。'),
        ('url', '文件公开访问地址', '文件公开访问地址。'),
        ('publicAccess', '是否公开访问', '是否允许通过公开内容接口访问。')
)
UPDATE lowcode_field field
SET label = field_metadata.label,
    remark = field_metadata.remark,
    update_time = TIMESTAMP '2026-08-18 18:56:00'
FROM lowcode_model model, field_metadata
WHERE field.model_id = model.id
  AND model.model_code = 'storedFile'
  AND field.field_code = field_metadata.field_code
  AND (
      field.label IS DISTINCT FROM field_metadata.label
      OR field.remark IS DISTINCT FROM field_metadata.remark
  );
