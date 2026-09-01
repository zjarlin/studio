UPDATE lowcode_model
SET entity_config = jsonb_set(
        jsonb_set(
            COALESCE(entity_config, '{}'::JSONB),
            '{superTypes}',
            '[]'::JSONB
        ),
        '{inheritedRelationCodes}',
        '[]'::JSONB
    ),
    update_time = TIMESTAMP '2026-08-22 10:10:00',
    version = version + 1
WHERE model_code = 'systemDept'
  AND (
      COALESCE(entity_config -> 'superTypes', '[]'::JSONB) <> '[]'::JSONB
      OR COALESCE(entity_config -> 'inheritedRelationCodes', '[]'::JSONB) <> '[]'::JSONB
  );
