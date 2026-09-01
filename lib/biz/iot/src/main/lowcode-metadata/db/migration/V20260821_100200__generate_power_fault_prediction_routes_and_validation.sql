UPDATE lowcode_dto
SET fields = $json$[
      {
        "name": "processDescription",
        "nullability": "NON_NULL",
        "schema": {"type": "string", "description": "处理描述。"},
        "validations": [{"code": "notBlank", "message": "处理描述不能为空"}]
      }
    ]$json$::jsonb,
    version = version + 1,
    update_time = TIMESTAMP '2026-08-21 10:02:00'
WHERE dto_code = 'powerFaultPredictionProcessInput';

UPDATE lowcode_api_contract
SET path = '/ai/power/fault-prediction',
    operations = $json$[
      {
        "operationCode": "findPage",
        "name": "分页查询故障预警",
        "path": "/ai/power/fault-prediction-domain/page",
        "method": "GET",
        "implementation": "SERVICE_ONLY",
        "parameters": [
          {"name": "query", "location": "QUERY", "required": true, "schema": {"typeRef": {"dtoCode": "powerFaultPredictionPageInput"}}},
          {"name": "context", "location": "QUERY", "required": true, "schema": {"kotlinType": {"qualifiedName": "site.addzero.platform.core.CallContext", "arguments": [], "nullable": false}}}
        ],
        "responseBody": {"required": true, "schema": {"kotlinType": {"qualifiedName": "site.addzero.platform.core.PageResult", "arguments": [{"qualifiedName": "site.addzero.biz.iot.prediction.generated.entity.PowerFaultPrediction", "arguments": [], "nullable": false}], "nullable": false}}}
      },
      {
        "operationCode": "findDetail",
        "name": "查询故障预警详情",
        "path": "/ai/power/fault-prediction-domain/detail",
        "method": "GET",
        "implementation": "SERVICE_ONLY",
        "parameters": [
          {"name": "id", "location": "QUERY", "required": true, "schema": {"type": "integer", "format": "int64"}},
          {"name": "context", "location": "QUERY", "required": true, "schema": {"kotlinType": {"qualifiedName": "site.addzero.platform.core.CallContext", "arguments": [], "nullable": false}}}
        ],
        "responseBody": {"required": true, "schema": {"kotlinType": {"qualifiedName": "site.addzero.biz.iot.prediction.generated.entity.PowerFaultPrediction", "arguments": [], "nullable": false}}}
      },
      {
        "operationCode": "startProcessing",
        "name": "开始处理故障预警",
        "path": "/ai/power/fault-prediction/start-processing",
        "method": "PUT",
        "callContext": true,
        "parameters": [
          {"name": "id", "location": "QUERY", "required": true, "schema": {"type": "integer", "format": "int64"}}
        ],
        "responseBody": {"required": true, "schema": {"type": "boolean"}}
      },
      {
        "operationCode": "process",
        "name": "完成故障预警处理",
        "path": "/ai/power/fault-prediction/process",
        "method": "PUT",
        "callContext": true,
        "parameters": [
          {"name": "id", "location": "QUERY", "required": true, "schema": {"type": "integer", "format": "int64"}}
        ],
        "requestBody": {"required": true, "schema": {"typeRef": {"dtoCode": "powerFaultPredictionProcessInput"}}},
        "responseBody": {"required": true, "schema": {"type": "boolean"}}
      }
    ]$json$::jsonb,
    version = version + 1,
    update_time = TIMESTAMP '2026-08-21 10:02:00'
WHERE contract_code = 'powerFaultPredictionApplication';
