-- 保留统一公开资源路径，同时恢复修改操作原有的认证和权限语义。
UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'updateCompany' THEN
                    jsonb_set(
                        jsonb_set(operation, '{authenticated}', 'true'::JSONB),
                        '{permission}',
                        to_jsonb('site:about:update'::TEXT)
                    )
                WHEN operation ->> 'operationCode' = 'updateConfig' THEN
                    jsonb_set(
                        jsonb_set(operation, '{authenticated}', 'true'::JSONB),
                        '{permission}',
                        to_jsonb('site:config:update'::TEXT)
                    )
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-15 16:50:00'
WHERE contract_code IN ('companyProfile', 'siteConfig');
