-- OpenAPI 标签由契约说明的首句稳定派生。
UPDATE lowcode_api_contract
SET description = '行业动态。面向公开站点的查询契约。',
    version = version + 1,
    update_time = TIMESTAMP '2026-08-24 17:07:00'
WHERE contract_code = 'publicIndustryInformation';
