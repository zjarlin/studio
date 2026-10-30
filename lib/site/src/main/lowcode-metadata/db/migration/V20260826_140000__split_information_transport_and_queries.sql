-- 公开 HTTP 契约只保留传输元数据，内部查询契约继续生成类型化 Service。
DO $$
DECLARE
    operation_count INTEGER;
BEGIN
    SELECT jsonb_array_length(contract.operations)
    INTO operation_count
    FROM lowcode_api_contract contract
    WHERE contract.contract_code = 'publicIndustryInformation';

    IF operation_count IS DISTINCT FROM 4 THEN
        RAISE EXCEPTION '公开行业动态契约必须包含 4 个操作，当前为 %', operation_count;
    END IF;
END
$$;

WITH public_contract AS (
    SELECT contract.feature_id, contract.operations
    FROM lowcode_api_contract contract
    WHERE contract.contract_code = 'publicIndustryInformation'
), query_contract AS (
    SELECT
        public_contract.feature_id,
        jsonb_agg(
            operation.value || jsonb_build_object(
                'path', '/site/information-domain/' || (operation.value ->> 'operationCode'),
                'transport', 'INTERNAL',
                'implementation', 'SERVICE_ONLY',
                'responseEnvelope', false
            )
            ORDER BY operation.value ->> 'operationCode'
        ) AS operations
    FROM public_contract
    CROSS JOIN LATERAL jsonb_array_elements(public_contract.operations) operation(value)
    GROUP BY public_contract.feature_id
)
INSERT INTO lowcode_api_contract (
    id, create_time, update_time, contract_code, name, feature_id, class_name, path,
    status, version, description, operations
)
SELECT
    -2026082614001,
    TIMESTAMP '2026-08-26 14:00:00',
    TIMESTAMP '2026-08-26 14:00:00',
    'informationQueries',
    '行业动态查询服务',
    query_contract.feature_id,
    'InformationQueryService',
    '/site/information-domain',
    1,
    1,
    '行业动态公开查询的内部领域服务，不安装 HTTP 路由。',
    query_contract.operations
FROM query_contract
ON CONFLICT (contract_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    feature_id = EXCLUDED.feature_id,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    status = EXCLUDED.status,
    version = lowcode_api_contract.version + 1,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations;

UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(
            operation.value || jsonb_build_object('implementation', 'EXISTING_REST')
            ORDER BY operation.value ->> 'operationCode'
        )
        FROM jsonb_array_elements(contract.operations) operation(value)
    ),
    version = contract.version + 1,
    update_time = TIMESTAMP '2026-08-26 14:00:00'
WHERE contract.contract_code = 'publicIndustryInformation';
