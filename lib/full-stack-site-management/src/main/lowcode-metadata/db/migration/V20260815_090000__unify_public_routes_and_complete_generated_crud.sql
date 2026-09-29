-- Public reads remain anonymous. Mutations that require management permissions share
-- the same public resource path instead of maintaining a parallel /api/admin tree.
UPDATE lowcode_api_contract contract
SET path = '/api/public/about/company',
    operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'updateCompany' THEN
                    jsonb_set(operation, '{path}', to_jsonb('/api/public/about/company'::TEXT))
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
        WHERE operation ->> 'operationCode' <> 'getAdminCompany'
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-15 09:00:00'
WHERE contract_code = 'companyProfile';

UPDATE lowcode_api_contract contract
SET path = '/api/public/config',
    operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'updateConfig' THEN
                    jsonb_set(operation, '{path}', to_jsonb('/api/public/config'::TEXT))
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
        WHERE operation ->> 'operationCode' <> 'getAdminConfig'
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-15 09:00:00'
WHERE contract_code = 'siteConfig';

UPDATE lowcode_api_contract contract
SET path = '/api/public/news',
    operations = (
        SELECT jsonb_agg(
            jsonb_set(
                operation,
                '{path}',
                to_jsonb(
                    CASE
                        WHEN operation ->> 'operationCode' = 'createNews' THEN '/api/public/news'
                        ELSE '/api/public/news/{id}'
                    END::TEXT
                )
            )
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
        WHERE operation ->> 'operationCode' NOT IN ('listAdminNews', 'getAdminNews')
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-15 09:00:00'
WHERE contract_code = 'adminNews';

-- Every active site entity exposes the same generated CRUD surface. Authentication
-- and permission checks are supplied by the platform CRUD route generator.
UPDATE lowcode_route_binding
SET route_config = jsonb_set(
        route_config,
        '{enabledOperations}',
        '["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"]'::JSONB
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-15 09:00:00'
WHERE target_module = ':lib:biz:offcial';

INSERT INTO lowcode_route_binding (
    id, create_time, update_time, route_code, target_module, status, version, route_config
)
VALUES
(
    -2026081509001,
    TIMESTAMP '2026-08-15 09:00:00',
    TIMESTAMP '2026-08-15 09:00:00',
    'site.addzero.biz.site.about.generated.CompanyProfile',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {
      "packageName":"site.addzero.biz.site.about",
      "qualifiedName":"site.addzero.biz.site.about.generated.CompanyProfile",
      "className":"CompanyProfile",
      "description":"公司介绍。",
      "path":"/site/company-profile",
      "aliasPaths":[],
      "permissionPrefix":"site:about",
      "fetchPaths":["coverFile.id","coverFile.url","coverFile.name","coverFile.type"],
      "excludePaths":[],
      "enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],
      "tree":null,
      "excel":null,
      "properties":[],
      "queryFields":[{"propertyName":"title","parameterName":"title","operator":"LIKE","type":"string","format":null,"description":"公司标题。"}],
      "customOperations":[]
    }$json$::JSONB
),
(
    -2026081509002,
    TIMESTAMP '2026-08-15 09:00:00',
    TIMESTAMP '2026-08-15 09:00:00',
    'site.addzero.biz.site.config.generated.SiteConfig',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {
      "packageName":"site.addzero.biz.site.config",
      "qualifiedName":"site.addzero.biz.site.config.generated.SiteConfig",
      "className":"SiteConfig",
      "description":"站点配置。",
      "path":"/site/config",
      "aliasPaths":[],
      "permissionPrefix":"site:config",
      "fetchPaths":["wechatQrFile.id","wechatQrFile.url","wechatQrFile.name","wechatQrFile.type"],
      "excludePaths":[],
      "enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],
      "tree":null,
      "excel":null,
      "properties":[],
      "queryFields":[{"propertyName":"siteName","parameterName":"siteName","operator":"LIKE","type":"string","format":null,"description":"站点名称。"}],
      "customOperations":[]
    }$json$::JSONB
),
(
    -2026081509003,
    TIMESTAMP '2026-08-15 09:00:00',
    TIMESTAMP '2026-08-15 09:00:00',
    'site.addzero.biz.site.news.generated.SiteNews',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {
      "packageName":"site.addzero.biz.site.news",
      "qualifiedName":"site.addzero.biz.site.news.generated.SiteNews",
      "className":"SiteNews",
      "description":"站点新闻。",
      "path":"/site/news",
      "aliasPaths":[],
      "permissionPrefix":"site:news",
      "fetchPaths":["coverFile.id","coverFile.url","coverFile.name","coverFile.type"],
      "excludePaths":["deletedAt"],
      "enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],
      "tree":null,
      "excel":null,
      "properties":[],
      "queryFields":[
        {"propertyName":"title","parameterName":"title","operator":"LIKE","type":"string","format":null,"description":"新闻标题。"},
        {"propertyName":"category","parameterName":"category","operator":"EQ","type":"string","format":null,"description":"新闻分类。"},
        {"propertyName":"status","parameterName":"status","operator":"EQ","type":"string","format":null,"description":"新闻状态。"},
        {"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}
      ],
      "customOperations":[]
    }$json$::JSONB
)
ON CONFLICT (route_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = lowcode_route_binding.version + 1,
    route_config = EXCLUDED.route_config;
