-- 首页发布页使用 tenant 0 作为随应用交付的默认版本；租户可发布同 code 覆盖它。
-- 快照引用上一条迁移中的全局多文件图元，不复制 390 KiB 编译产物。
INSERT INTO iot_scada_page_release(
    tenant_id, code, revision, name, screen_code, published_at, operator_id, payload
)
SELECT
    0,
    'home_overview',
    1,
    '首页',
    'home_overview',
    1763172000000,
    NULL,
    jsonb_build_object(
        'code', 'home_overview',
        'name', '首页',
        'revision', '1',
        'screenCode', 'home_overview',
        'stateRevision', '1',
        'publishedAt', 1763172000000,
        'assets', jsonb_build_array(
            jsonb_build_object(
                'id', '681510160000000001',
                'code', 'home_overview',
                'name', '首页',
                'kind', 'SCREEN',
                'revision', '1',
                'content', jsonb_build_object(
                    'id', 'home_overview',
                    'name', '首页',
                    'scadaDrawing', jsonb_build_object(
                        'version', 1,
                        'width', 1024,
                        'height', 640,
                        'nodes', jsonb_build_array(
                            jsonb_build_object(
                                'id', 'home_0',
                                'symbol', 'custom_home_overview',
                                'x', 0,
                                'y', 0,
                                'scale', 1,
                                'rotation', 0,
                                'label', '首页概览',
                                'state', 'idle',
                                'config', jsonb_build_object(
                                    'componentProps', jsonb_build_object(
                                        'title', '欢迎回来',
                                        'subtitle', '水质处理数字孪生平台 · 全链路运行正常',
                                        'label', '示例水厂',
                                        'entries', jsonb_build_array(
                                            jsonb_build_object('path', '/system/user', 'title', '用户与权限', 'description', '账号、角色与菜单授权集中配置。', 'icon', 'settings', 'tone', 'blue', 'action', '进入系统'),
                                            jsonb_build_object('path', '/infra/config', 'title', '基础设施', 'description', '参数、文件与运行环境可追溯。', 'icon', 'monitor', 'tone', 'teal', 'action', '查看配置'),
                                            jsonb_build_object('path', 'settings', 'title', '个性化设置', 'description', '主题、布局与偏好按账号保存。', 'icon', 'pulse', 'tone', 'violet', 'action', '打开设置')
                                        ),
                                        'tips', jsonb_build_array(
                                            jsonb_build_object('title', '导航与页签', 'description', '侧栏切换功能，页签保留当前上下文。'),
                                            jsonb_build_object('title', '图元与画面', 'description', '选择集或整张画面都能存成图元复用。'),
                                            jsonb_build_object('title', '个性化设置', 'description', '主题、布局与开发者工具按账号保存。')
                                        )
                                    )
                                )
                            )
                        ),
                        'connections', jsonb_build_array(),
                        'shapes', jsonb_build_array()
                    )
                )
            ),
            jsonb_build_object(
                'id', source.id::text,
                'code', source.code,
                'name', source.name,
                'kind', source.kind,
                'revision', source.revision::text,
                'content', source.content
            )
        )
    )::text
FROM iot_scada_asset source
WHERE source.kind='SYMBOL'
  AND source.code='custom_home_overview'
  AND source.deleted=0
  AND NOT EXISTS (
      SELECT 1 FROM iot_scada_page_release
      WHERE tenant_id=0 AND code='home_overview' AND revision=1
  )
ON CONFLICT DO NOTHING;
