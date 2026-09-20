UPDATE lowcode_route_binding
SET route_config = jsonb_set(route_config, '{authenticated}', 'true'::JSONB, true),
    version = version + 1,
    update_time = TIMESTAMP '2026-09-20 13:00:00'
WHERE contributor_id = '${contributorId}'
  AND route_config ->> 'path' IN (
      '/site/banner',
      '/site/partner',
      '/site/product',
      '/site/solution',
      '/site/news',
      '/site/information',
      '/site/company-profile',
      '/site/company-history',
      '/site/company-certificate',
      '/site/config',
      '/site/contact-lead',
      '/site/demo-booking',
      '/site/job'
  )
  AND route_config ->> 'authenticated' IS DISTINCT FROM 'true';

UPDATE lowcode_model
SET route_config = jsonb_set(route_config, '{authenticated}', 'true'::JSONB, true),
    version = version + 1,
    update_time = TIMESTAMP '2026-09-20 13:00:00'
WHERE route_config IS NOT NULL
  AND EXISTS (
      SELECT 1
      FROM library_feature feature
      INNER JOIN lowcode_definition definition ON definition.id = feature.library_id
      WHERE feature.id = lowcode_model.feature_id
        AND definition.code = '${contributorId}'
  )
  AND route_config ->> 'path' IN (
      '/site/banner',
      '/site/partner',
      '/site/product',
      '/site/solution',
      '/site/news',
      '/site/information',
      '/site/company-profile',
      '/site/company-history',
      '/site/company-certificate',
      '/site/config',
      '/site/contact-lead',
      '/site/demo-booking',
      '/site/job'
  )
  AND route_config ->> 'authenticated' IS DISTINCT FROM 'true';

WITH rewritten_contract AS (
    SELECT
        contract.id,
        jsonb_agg(
            CASE
                WHEN operation.value ->> 'path' LIKE '/api/public/%'
                    AND operation.value ->> 'method' = 'GET' THEN
                    jsonb_set(
                        jsonb_set(operation.value, '{authenticated}', 'false'::JSONB, true),
                        '{permission}',
                        'null'::JSONB,
                        true
                    )
                WHEN operation.value ->> 'path' LIKE '/site/%' THEN
                    jsonb_set(operation.value, '{authenticated}', 'true'::JSONB, true)
                ELSE operation.value
            END
            ORDER BY operation.ordinal
        ) AS operations
    FROM lowcode_api_contract contract
    CROSS JOIN LATERAL jsonb_array_elements(contract.operations)
        WITH ORDINALITY AS operation(value, ordinal)
    WHERE EXISTS (
        SELECT 1
        FROM library_feature feature
        INNER JOIN lowcode_definition definition ON definition.id = feature.library_id
        WHERE feature.id = contract.feature_id
          AND definition.code = '${contributorId}'
    )
    GROUP BY contract.id
)
UPDATE lowcode_api_contract contract
SET operations = rewritten_contract.operations,
    version = contract.version + 1,
    update_time = TIMESTAMP '2026-09-20 13:00:00'
FROM rewritten_contract
WHERE contract.id = rewritten_contract.id
  AND contract.operations IS DISTINCT FROM rewritten_contract.operations;

-- 官网本身不承载登录，管理端统一使用宿主 system-user 认证入口。
UPDATE lowcode_api_contract contract
SET status = 0,
    version = contract.version + 1,
    update_time = TIMESTAMP '2026-09-20 13:00:00'
WHERE contract.contract_code = 'siteLogin'
  AND contract.status <> 0
  AND EXISTS (
      SELECT 1
      FROM library_feature feature
      INNER JOIN lowcode_definition definition ON definition.id = feature.library_id
      WHERE feature.id = contract.feature_id
        AND definition.code = '${contributorId}'
  );
