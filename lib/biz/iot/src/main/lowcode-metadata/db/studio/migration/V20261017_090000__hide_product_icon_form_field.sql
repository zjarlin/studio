-- 产品图片(image)已在基本信息左上作为唯一产品视觉；产品图标(icon)与产品图片使用同一上传控件，
-- 且全库没有数据，表单里并列展示会形成重复图片字段。隐藏 icon 的表单控件，
-- 保留列与接口字段，历史数据仍可读取。
UPDATE lowcode_field
SET form_visible = false,
    update_time = TIMESTAMP '2026-10-17 09:00:00'
WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotProduct')
  AND field_code = 'icon';

UPDATE lowcode_model
SET update_time = TIMESTAMP '2026-10-17 09:00:00',
    version = version + 1
WHERE model_code = 'iotProduct';
