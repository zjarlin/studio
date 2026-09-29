DO $$
BEGIN
IF to_regclass('public.lowcode_api_contract') IS NOT NULL THEN
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module, status, version,
    description, operations, create_time, update_time
)
VALUES
(
    -2026081011201,
    'publicNews',
    '公开新闻服务',
    'site.addzero.biz.site.news.contract',
    'PublicNewsService',
    '/api/public/news',
    ':lib:biz:offcial',
    1,
    1,
    '面向公开站点的匿名新闻查询契约',
    $json$[
      {
        "operationCode": "listPublicNews", "name": "分页查询公开新闻", "path": "/api/public/news",
        "method": "GET", "transport": "HTTP", "authenticated": false, "permission": null,
        "parameters": [
          {"name": "category", "location": "QUERY", "required": false, "schema": {"type": "string"}},
          {"name": "page", "location": "QUERY", "required": false, "schema": {"type": "integer", "format": "int32"}},
          {"name": "pageSize", "location": "QUERY", "required": false, "schema": {"type": "integer", "format": "int32"}}
        ],
        "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "total": {"type": "integer", "format": "int64"},
            "list": {"type": "array", "items": {"typeRef": {"modelCode": "siteNews", "dtoCode": "newsListView"}}}
          }, "required": ["total", "list"]
        }},
        "responseEnvelope": true
      },
      {
        "operationCode": "getPublicNews", "name": "查询公开新闻详情", "path": "/api/public/news/{id}",
        "method": "GET", "transport": "HTTP", "authenticated": false, "permission": null,
        "parameters": [{"name": "id", "location": "PATH", "required": true, "schema": {"type": "integer", "format": "int64"}}],
        "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "typeRef": {"modelCode": "siteNews", "dtoCode": "newsDetailView"}
        }},
        "responseEnvelope": true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-12 15:00:00',
    TIMESTAMP '2026-08-12 15:00:00'
),
(
    -2026081011202,
    'adminNews',
    '新闻管理服务',
    'site.addzero.biz.site.news.contract',
    'AdminNewsService',
    '/api/admin/news',
    ':lib:biz:offcial',
    1,
    1,
    '需要身份与指定权限的新闻管理契约',
    $json$[
      {
        "operationCode": "listAdminNews", "name": "分页查询新闻", "path": "/api/admin/news",
        "method": "GET", "transport": "HTTP", "authenticated": true, "permission": "site:news:query",
        "parameters": [
          {"name": "category", "location": "QUERY", "required": false, "schema": {"type": "string"}},
          {"name": "status", "location": "QUERY", "required": false, "schema": {"type": "string"}},
          {"name": "page", "location": "QUERY", "required": false, "schema": {"type": "integer", "format": "int32"}},
          {"name": "pageSize", "location": "QUERY", "required": false, "schema": {"type": "integer", "format": "int32"}}
        ],
        "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {
          "type": "object", "properties": {
            "total": {"type": "integer", "format": "int64"},
            "list": {"type": "array", "items": {"typeRef": {"modelCode": "siteNews", "dtoCode": "newsListView"}}}
          }, "required": ["total", "list"]
        }},
        "responseEnvelope": true
      },
      {
        "operationCode": "getAdminNews", "name": "查询新闻详情", "path": "/api/admin/news/{id}",
        "method": "GET", "transport": "HTTP", "authenticated": true, "permission": "site:news:query",
        "parameters": [{"name": "id", "location": "PATH", "required": true, "schema": {"type": "integer", "format": "int64"}}],
        "requestBody": null,
        "responseBody": {"contentType": "application/json", "required": true, "schema": {"typeRef": {"modelCode": "siteNews", "dtoCode": "newsDetailView"}}},
        "responseEnvelope": true
      },
      {
        "operationCode": "createNews", "name": "创建新闻", "path": "/api/admin/news",
        "method": "POST", "transport": "HTTP", "authenticated": true, "permission": "site:news:create",
        "parameters": [],
        "requestBody": {"contentType": "application/json", "required": true, "schema": {"typeRef": {"modelCode": "siteNews", "dtoCode": "newsRequest"}}},
        "responseBody": {"contentType": "application/json", "required": true, "schema": {"typeRef": {"modelCode": "siteNews", "dtoCode": "newsDetailView"}}},
        "responseEnvelope": true
      },
      {
        "operationCode": "updateNews", "name": "更新新闻", "path": "/api/admin/news/{id}",
        "method": "PUT", "transport": "HTTP", "authenticated": true, "permission": "site:news:update",
        "parameters": [{"name": "id", "location": "PATH", "required": true, "schema": {"type": "integer", "format": "int64"}}],
        "requestBody": {"contentType": "application/json", "required": true, "schema": {"typeRef": {"modelCode": "siteNews", "dtoCode": "newsRequest"}}},
        "responseBody": {"contentType": "application/json", "required": true, "schema": {"typeRef": {"modelCode": "siteNews", "dtoCode": "newsDetailView"}}},
        "responseEnvelope": true
      },
      {
        "operationCode": "deleteNews", "name": "删除新闻", "path": "/api/admin/news/{id}",
        "method": "DELETE", "transport": "HTTP", "authenticated": true, "permission": "site:news:delete",
        "parameters": [{"name": "id", "location": "PATH", "required": true, "schema": {"type": "integer", "format": "int64"}}],
        "requestBody": null, "responseBody": null, "responseEnvelope": true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-12 15:00:00',
    TIMESTAMP '2026-08-12 15:00:00'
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
END IF;
END
$$;
