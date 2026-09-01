UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(operation ORDER BY operation ->> 'operationCode')
            FROM (
                SELECT operation
                FROM jsonb_array_elements(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
                WHERE operation ->> 'operationCode' <> 'getValueByKey'

                UNION ALL

                SELECT operation
                FROM jsonb_array_elements(
                    $json$
                    [
                      {
                        "operationCode": "getValueByKey",
                        "name": "按键读取配置值",
                        "description": "读取指定配置键对应的全部配置值。",
                        "path": "/infra/config/get-value-by-key",
                        "method": "GET",
                        "implementation": "EXISTING_REST",
                        "parameters": [
                          {
                            "name": "key",
                            "location": "QUERY",
                            "required": true,
                            "description": "配置键。",
                            "schema": {"type": "string"}
                          }
                        ],
                        "responseBody": {
                          "description": "配置值列表。",
                          "schema": {
                            "type": "array",
                            "items": {"type": "string"}
                          }
                        }
                      }
                    ]
                    $json$::JSONB
                ) operation
            ) merged_operations
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-22 10:01:00'
WHERE model.model_code = 'systemConfig';
