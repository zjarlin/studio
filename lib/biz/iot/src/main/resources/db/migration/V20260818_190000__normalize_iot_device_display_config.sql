-- 将历史上双重编码的展示配置还原为 JSONB 对象，保留已经规范化的对象和 JSON null。
UPDATE "iot_device"
SET "display_config" = ("display_config" #>> '{}')::JSONB
WHERE JSONB_TYPEOF("display_config") = 'string'
  AND BTRIM("display_config" #>> '{}') LIKE '{%}';
