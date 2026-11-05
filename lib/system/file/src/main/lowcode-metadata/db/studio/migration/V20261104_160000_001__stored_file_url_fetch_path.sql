-- 系统文件(StoredFile)列表接口需返回 url 公式字段（统一内容接口相对路径），供前端展示与预览。
-- url 是 Jimmer @Formula 计算属性，allScalarFields() 不含它，必须在 route_config.fetchPaths
-- 显式声明，分页响应 Fetcher 才会取该字段；否则 /infra/file/page 响应缺 url，前端 URL 列与预览空白。
UPDATE ${studioSchema}.lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{fetchPaths}',
        coalesce(model.route_config -> 'fetchPaths', '[]'::jsonb) || '["url"]'::jsonb
    ),
    version = model.version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE model.model_code = 'storedFile'
  AND NOT (coalesce(model.route_config -> 'fetchPaths', '[]'::jsonb) ? 'url');
