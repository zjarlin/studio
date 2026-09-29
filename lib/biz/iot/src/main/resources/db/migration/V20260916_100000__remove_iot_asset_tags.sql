-- 先移除关联表，再移除退出领域模型的标签定义；不级联删除其他资产。
DROP TABLE IF EXISTS iot_product_tag;
DROP TABLE IF EXISTS iot_device_tag;
DROP TABLE IF EXISTS iot_tag;
