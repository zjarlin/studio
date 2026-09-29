UPDATE lowcode_model AS model
SET route_config = CASE
    WHEN jsonb_typeof(model.route_config -> 'customOperations') = 'array' THEN
        jsonb_set(
            model.route_config - 'permissionPrefix',
            '{customOperations}',
            (
                SELECT COALESCE(jsonb_agg(operation - 'permission' ORDER BY ordinal), '[]'::JSONB)
                FROM jsonb_array_elements(model.route_config -> 'customOperations')
                    WITH ORDINALITY AS item(operation, ordinal)
            ),
            true
        )
    ELSE model.route_config - 'permissionPrefix'
END
WHERE model.route_config IS NOT NULL
  AND (
      model.route_config ? 'permissionPrefix'
      OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
              CASE
                  WHEN jsonb_typeof(model.route_config -> 'customOperations') = 'array'
                      THEN model.route_config -> 'customOperations'
                  ELSE '[]'::JSONB
              END
          ) operation
          WHERE operation ? 'permission'
      )
  );

UPDATE lowcode_route_binding AS binding
SET route_config = CASE
    WHEN jsonb_typeof(binding.route_config -> 'customOperations') = 'array' THEN
        jsonb_set(
            binding.route_config - 'permissionPrefix',
            '{customOperations}',
            (
                SELECT COALESCE(jsonb_agg(operation - 'permission' ORDER BY ordinal), '[]'::JSONB)
                FROM jsonb_array_elements(binding.route_config -> 'customOperations')
                    WITH ORDINALITY AS item(operation, ordinal)
            ),
            true
        )
    ELSE binding.route_config - 'permissionPrefix'
END
WHERE binding.route_config ? 'permissionPrefix'
   OR EXISTS (
       SELECT 1
       FROM jsonb_array_elements(
           CASE
               WHEN jsonb_typeof(binding.route_config -> 'customOperations') = 'array'
                   THEN binding.route_config -> 'customOperations'
               ELSE '[]'::JSONB
           END
       ) operation
       WHERE operation ? 'permission'
   );

UPDATE lowcode_api_contract AS contract
SET operations = (
        SELECT COALESCE(jsonb_agg(operation - 'permission' ORDER BY ordinal), '[]'::JSONB)
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
    ),
    version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(contract.operations) operation
    WHERE operation ? 'permission'
);
