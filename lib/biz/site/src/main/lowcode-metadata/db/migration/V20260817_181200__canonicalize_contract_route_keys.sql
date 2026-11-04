UPDATE lowcode_api_contract AS contract
SET path = '/api/public/about/company',
    operations = (
        SELECT COALESCE(
            jsonb_agg(
                CASE
                    WHEN operation ->> 'operationCode' = 'updateCompany' THEN
                        jsonb_set(operation - 'permission', '{path}', to_jsonb('/api/public/about/company'::TEXT))
                    ELSE operation - 'permission'
                END
                ORDER BY ordinal
            ),
            '[]'::JSONB
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
        WHERE operation ->> 'operationCode' <> 'getAdminCompany'
    ),
    version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE contract_code = 'companyProfile';

UPDATE lowcode_api_contract AS contract
SET path = '/api/public/config',
    operations = (
        SELECT COALESCE(
            jsonb_agg(
                CASE
                    WHEN operation ->> 'operationCode' = 'updateConfig' THEN
                        jsonb_set(operation - 'permission', '{path}', to_jsonb('/api/public/config'::TEXT))
                    ELSE operation - 'permission'
                END
                ORDER BY ordinal
            ),
            '[]'::JSONB
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
        WHERE operation ->> 'operationCode' <> 'getAdminConfig'
    ),
    version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE contract_code = 'siteConfig';

UPDATE lowcode_api_contract AS contract
SET path = '/api/public/news',
    operations = (
        SELECT COALESCE(
            jsonb_agg(
                jsonb_set(
                    operation - 'permission',
                    '{path}',
                    to_jsonb(
                        CASE
                            WHEN operation ->> 'operationCode' = 'createNews' THEN '/api/public/news'
                            ELSE '/api/public/news/{id}'
                        END::TEXT
                    )
                )
                ORDER BY ordinal
            ),
            '[]'::JSONB
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
        WHERE operation ->> 'operationCode' NOT IN ('listAdminNews', 'getAdminNews')
    ),
    version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE contract_code = 'adminNews';
