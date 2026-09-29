-- informationDetailView 是契约可直接复用的命名 DTO，不是实体投影引用。
UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(
            CASE operation ->> 'operationCode'
                WHEN 'getLatestInformation' THEN jsonb_set(
                    operation,
                    '{responseBody,schema,typeRef}',
                    '{"dtoCode":"informationDetailView"}'::JSONB,
                    true
                )
                ELSE operation
            END
            ORDER BY operation ->> 'operationCode'
        )
        FROM jsonb_array_elements(contract.operations) operation
    ),
    version = contract.version + 1,
    update_time = TIMESTAMP '2026-08-24 17:05:00'
WHERE contract.contract_code = 'publicIndustryInformation';
