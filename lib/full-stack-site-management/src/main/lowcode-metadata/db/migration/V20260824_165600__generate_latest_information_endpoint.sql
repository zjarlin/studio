-- 将最新行业动态查询收口到公开契约，由生成链统一产出 Service、Controller 和 OpenAPI。
UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(operation ORDER BY operation ->> 'operationCode')
        FROM (
            SELECT operation
            FROM jsonb_array_elements(contract.operations) operation
            WHERE operation ->> 'operationCode' <> 'getLatestInformation'

            UNION ALL

            SELECT $json$
            {
              "operationCode": "getLatestInformation",
              "name": "查询最新行业动态",
              "description": "按主键倒序查询最近发布、已启用且未逻辑删除的一条行业动态。",
              "path": "/api/public/information/latest",
              "method": "GET",
              "transport": "HTTP",
              "implementation": "GENERATED",
              "authenticated": false,
              "callContext": false,
              "permission": null,
              "parameters": [],
              "requestBody": null,
              "responseBody": {
                "contentType": "application/json",
                "required": false,
                "description": "最新一条行业动态；没有符合条件的数据时 data 为 null。",
                "schema": {
                  "typeRef": {
                    "modelCode": "siteIndustryInformation",
                    "dtoCode": "informationDetailView"
                  }
                }
              },
              "responseEnvelope": true
            }
            $json$::JSONB
        ) merged_operations
    ),
    version = contract.version + 1,
    update_time = TIMESTAMP '2026-08-24 16:56:00'
WHERE contract.contract_code = 'publicIndustryInformation';
