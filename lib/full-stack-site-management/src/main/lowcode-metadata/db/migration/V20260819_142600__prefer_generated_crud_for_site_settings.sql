-- 公司简介和站点配置已由元数据生成完整 CRUD，不再维护重复的语义别名契约。
UPDATE lowcode_api_contract
SET status = 0,
    version = version + 1,
    update_time = TIMESTAMP '2026-08-19 14:26:00'
WHERE contract_code IN ('companyProfile', 'siteConfig')
  AND status <> 0;
