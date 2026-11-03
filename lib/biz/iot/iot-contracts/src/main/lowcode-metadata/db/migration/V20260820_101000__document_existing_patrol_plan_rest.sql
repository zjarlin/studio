-- 将巡检计划手写 REST 接口关联到结构化元数据，运行时仍由既有 Controller 实现。
UPDATE lowcode_model model
SET route_config = jsonb_set(
    model.route_config,
    '{customOperations}',
    (
        SELECT jsonb_agg(operation ORDER BY operation ->> 'operationCode')
        FROM (
            SELECT operation
            FROM jsonb_array_elements(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
            WHERE operation ->> 'operationCode' NOT IN (
                'createPatrolPlan',
                'generatePatrolTask',
                'upsertPatrolPlan'
            )

            UNION ALL

            SELECT operation
            FROM jsonb_array_elements(
                $json$
                [
                  {
                    "operationCode": "createPatrolPlan",
                    "name": "新增巡检计划",
                    "description": "新增巡检计划，计划编号和审计字段由服务端维护。",
                    "path": "/iot/patrol-plan/create",
                    "method": "POST",
                    "transport": "HTTP",
                    "implementation": "EXISTING_REST",
                    "authenticated": true,
                    "callContext": false,
                    "parameters": [],
                    "requestBody": {
                      "contentType": "application/json",
                      "required": true,
                      "description": "填写巡检计划业务数据。",
                      "schema": {
                        "type": null,
                        "typeRef": {"modelCode": "iotPatrolPlan", "dtoCode": ""},
                        "format": null,
                        "description": null,
                        "properties": {},
                        "required": [],
                        "items": null,
                        "enumValues": [],
                        "oneOf": []
                      }
                    },
                    "responseBody": {
                      "contentType": "application/json",
                      "required": true,
                      "description": "返回已保存的巡检计划。",
                      "schema": {
                        "type": null,
                        "typeRef": {"modelCode": "iotPatrolPlan", "dtoCode": ""},
                        "format": null,
                        "description": null,
                        "properties": {},
                        "required": [],
                        "items": null,
                        "enumValues": [],
                        "oneOf": []
                      }
                    },
                    "responseEnvelope": true
                  },
                  {
                    "operationCode": "generatePatrolTask",
                    "name": "生成巡检任务",
                    "description": "根据巡检计划立即生成一条巡检任务。",
                    "path": "/iot/patrol-plan/generate-task",
                    "method": "POST",
                    "transport": "HTTP",
                    "implementation": "EXISTING_REST",
                    "authenticated": true,
                    "callContext": false,
                    "parameters": [
                      {
                        "name": "id",
                        "location": "QUERY",
                        "required": true,
                        "description": "巡检计划编号。",
                        "schema": {
                          "type": "integer",
                          "typeRef": null,
                          "format": "int64",
                          "description": null,
                          "properties": {},
                          "required": [],
                          "items": null,
                          "enumValues": [],
                          "oneOf": []
                        }
                      }
                    ],
                    "requestBody": null,
                    "responseBody": {
                      "contentType": "application/json",
                      "required": true,
                      "description": "返回生成的巡检任务编号。",
                      "schema": {
                        "type": "integer",
                        "typeRef": null,
                        "format": "int64",
                        "description": null,
                        "properties": {},
                        "required": [],
                        "items": null,
                        "enumValues": [],
                        "oneOf": []
                      }
                    },
                    "responseEnvelope": true
                  },
                  {
                    "operationCode": "upsertPatrolPlan",
                    "name": "保存巡检计划",
                    "description": "有主键时更新巡检计划，无主键时新增巡检计划。",
                    "path": "/iot/patrol-plan/upsert",
                    "method": "POST",
                    "transport": "HTTP",
                    "implementation": "EXISTING_REST",
                    "authenticated": true,
                    "callContext": false,
                    "parameters": [],
                    "requestBody": {
                      "contentType": "application/json",
                      "required": true,
                      "description": "填写要保存的巡检计划业务数据。",
                      "schema": {
                        "type": null,
                        "typeRef": {"modelCode": "iotPatrolPlan", "dtoCode": ""},
                        "format": null,
                        "description": null,
                        "properties": {},
                        "required": [],
                        "items": null,
                        "enumValues": [],
                        "oneOf": []
                      }
                    },
                    "responseBody": {
                      "contentType": "application/json",
                      "required": true,
                      "description": "返回已保存的巡检计划。",
                      "schema": {
                        "type": null,
                        "typeRef": {"modelCode": "iotPatrolPlan", "dtoCode": ""},
                        "format": null,
                        "description": null,
                        "properties": {},
                        "required": [],
                        "items": null,
                        "enumValues": [],
                        "oneOf": []
                      }
                    },
                    "responseEnvelope": true
                  }
                ]
                $json$::JSONB
            ) operation
        ) merged_operations
    ),
    true
)
WHERE model.model_code = 'iotPatrolPlan';
