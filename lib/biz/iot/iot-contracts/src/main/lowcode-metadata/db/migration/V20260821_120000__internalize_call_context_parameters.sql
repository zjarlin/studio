UPDATE lowcode_api_contract AS contract
SET operations = (
    SELECT jsonb_agg(
        CASE
            WHEN EXISTS (
                SELECT 1
                FROM jsonb_array_elements(COALESCE(operation.value -> 'parameters', '[]'::jsonb)) AS parameter(value)
                WHERE parameter.value #>> '{schema,kotlinType,qualifiedName}' =
                      'site.addzero.platform.core.CallContext'
            ) THEN jsonb_set(
                operation.value || jsonb_build_object('callContext', true),
                '{parameters}',
                COALESCE(
                    (
                        SELECT jsonb_agg(parameter.value ORDER BY parameter.ordinality)
                        FROM jsonb_array_elements(COALESCE(operation.value -> 'parameters', '[]'::jsonb))
                            WITH ORDINALITY AS parameter(value, ordinality)
                        WHERE parameter.value #>> '{schema,kotlinType,qualifiedName}' IS DISTINCT FROM
                              'site.addzero.platform.core.CallContext'
                    ),
                    '[]'::jsonb
                )
            )
            ELSE operation.value
        END
        ORDER BY operation.ordinality
    )
    FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS operation(value, ordinality)
)
WHERE EXISTS (
      SELECT 1
      FROM jsonb_array_elements(contract.operations) AS operation(value)
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(operation.value -> 'parameters', '[]'::jsonb))
          AS parameter(value)
      WHERE parameter.value #>> '{schema,kotlinType,qualifiedName}' =
            'site.addzero.platform.core.CallContext'
  );
