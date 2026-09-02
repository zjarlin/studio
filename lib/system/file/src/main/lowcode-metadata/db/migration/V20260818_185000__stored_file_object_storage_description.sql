UPDATE lowcode_model
SET entity_config = jsonb_set(
        COALESCE(entity_config, '{}'::JSONB),
        '{description}',
        to_jsonb(E'系统文件。\n\n文件内容通过统一对象存储能力保存。'::TEXT),
        true
    ),
    update_time = TIMESTAMP '2026-08-18 18:50:00'
WHERE model_code = 'storedFile'
  AND entity_config ->> 'description'
      IS DISTINCT FROM E'系统文件。\n\n文件内容通过统一对象存储能力保存。';
