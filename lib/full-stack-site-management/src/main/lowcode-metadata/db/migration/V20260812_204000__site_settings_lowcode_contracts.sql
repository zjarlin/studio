INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module, status, version,
    description, operations, create_time, update_time
)
VALUES
(
    -2026081220001,
    'companyProfile',
    '公司介绍服务',
    'site.addzero.biz.site.about.contract',
    'CompanyProfileService',
    '/api/public/about/company',
    ':lib:biz:offcial',
    1,
    1,
    '公司介绍的公开查询与后台单例维护契约',
    $json$ [
      {
        "operationCode": "getCompany", "name": "查询公司介绍", "path": "/api/public/about/company",
        "method": "GET", "transport": "HTTP", "authenticated": false, "permission": null,
        "parameters": [], "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "title": {"type": "string"}, "summary": {"type": "string"},
            "contentHtml": {"type": "string"}, "coverUrl": {"type": "string"},
            "foundedYear": {"type": "string"}, "customerCount": {"type": "string"},
            "updatedAt": {"type": "string"}, "teamSize": {"type": "string"},
            "industryYears": {"type": "integer", "format": "int32"}
          }, "required": []
        }},
        "responseEnvelope": true
      },
      {
        "operationCode": "getAdminCompany", "name": "查询公司介绍", "path": "/api/admin/about/company",
        "method": "GET", "transport": "HTTP", "authenticated": true, "permission": "site:about:query",
        "parameters": [], "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "title": {"type": "string"}, "summary": {"type": "string"},
            "contentHtml": {"type": "string"}, "coverUrl": {"type": "string"},
            "foundedYear": {"type": "string"}, "customerCount": {"type": "string"},
            "updatedAt": {"type": "string"}, "teamSize": {"type": "string"},
            "industryYears": {"type": "integer", "format": "int32"}
          }, "required": []
        }},
        "responseEnvelope": true
      },
      {
        "operationCode": "updateCompany", "name": "修改公司介绍", "path": "/api/admin/about/company",
        "method": "PUT", "transport": "HTTP", "authenticated": true, "permission": "site:about:update",
        "parameters": [],
        "requestBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "title": {"type": "string"}, "summary": {"type": "string"},
            "contentHtml": {"type": "string"}, "coverUrl": {"type": "string"},
            "foundedYear": {"type": "string"}, "customerCount": {"type": "string"},
            "teamSize": {"type": "string"}
          }, "required": []
        }},
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "title": {"type": "string"}, "summary": {"type": "string"},
            "contentHtml": {"type": "string"}, "coverUrl": {"type": "string"},
            "foundedYear": {"type": "string"}, "customerCount": {"type": "string"},
            "updatedAt": {"type": "string"}, "teamSize": {"type": "string"},
            "industryYears": {"type": "integer", "format": "int32"}
          }, "required": []
        }},
        "responseEnvelope": true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-12 20:00:00',
    TIMESTAMP '2026-08-12 20:00:00'
),
(
    -2026081220002,
    'siteConfig',
    '站点配置服务',
    'site.addzero.biz.site.config.contract',
    'SiteConfigServiceContract',
    '/api/public/config',
    ':lib:biz:offcial',
    1,
    1,
    '站点配置的公开查询与后台单例维护契约',
    $json$ [
      {
        "operationCode": "getPublicConfig", "name": "查询官网配置", "path": "/api/public/config",
        "method": "GET", "transport": "HTTP", "authenticated": false, "permission": null,
        "parameters": [], "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "siteName": {"type": "string"}, "phone": {"type": "string"},
            "email": {"type": "string"}, "address": {"type": "string"},
            "icpNo": {"type": "string"}, "publicSecurityNo": {"type": "string"},
            "wechatQrUrl": {"type": "string"}, "copyrightText": {"type": "string"},
            "updatedAt": {"type": "string"}
          }, "required": []
        }},
        "responseEnvelope": true
      },
      {
        "operationCode": "getAdminConfig", "name": "查询官网配置", "path": "/api/admin/config",
        "method": "GET", "transport": "HTTP", "authenticated": true, "permission": "site:config:query",
        "parameters": [], "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "siteName": {"type": "string"}, "phone": {"type": "string"},
            "email": {"type": "string"}, "address": {"type": "string"},
            "icpNo": {"type": "string"}, "publicSecurityNo": {"type": "string"},
            "wechatQrUrl": {"type": "string"}, "copyrightText": {"type": "string"},
            "updatedAt": {"type": "string"}
          }, "required": []
        }},
        "responseEnvelope": true
      },
      {
        "operationCode": "updateConfig", "name": "修改官网配置", "path": "/api/admin/config",
        "method": "PUT", "transport": "HTTP", "authenticated": true, "permission": "site:config:update",
        "parameters": [],
        "requestBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "siteName": {"type": "string"}, "phone": {"type": "string"},
            "email": {"type": "string"}, "address": {"type": "string"},
            "icpNo": {"type": "string"}, "publicSecurityNo": {"type": "string"},
            "wechatQrUrl": {"type": "string"}, "copyrightText": {"type": "string"}
          }, "required": []
        }},
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "siteName": {"type": "string"}, "phone": {"type": "string"},
            "email": {"type": "string"}, "address": {"type": "string"},
            "icpNo": {"type": "string"}, "publicSecurityNo": {"type": "string"},
            "wechatQrUrl": {"type": "string"}, "copyrightText": {"type": "string"},
            "updatedAt": {"type": "string"}
          }, "required": []
        }},
        "responseEnvelope": true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-12 20:00:00',
    TIMESTAMP '2026-08-12 20:00:00'
)
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations,
    update_time = EXCLUDED.update_time;
