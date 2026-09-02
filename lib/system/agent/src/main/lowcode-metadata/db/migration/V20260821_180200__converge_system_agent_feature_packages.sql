UPDATE lowcode_model
SET package_name = 'site.addzero.biz.system.agent.conversation',
    entity_config = jsonb_set(
        entity_config,
        '{sourceQualifiedName}',
        to_jsonb('site.addzero.biz.system.agent.conversation.StoredAgentConversation'::TEXT),
        true
    ),
    route_config = jsonb_set(
        jsonb_set(
            route_config,
            '{packageName}',
            to_jsonb('site.addzero.biz.system.agent.conversation'::TEXT),
            true
        ),
        '{qualifiedName}',
        to_jsonb('site.addzero.biz.system.agent.conversation.StoredAgentConversation'::TEXT),
        true
    ),
    update_time = TIMESTAMP '2026-08-21 18:02:00'
WHERE model_code = 'agentConversation';

UPDATE library_definition library
SET spec = jsonb_set(
        library.spec,
        '{features}',
        jsonb_build_array(
            jsonb_build_object('featureCode', 'conversation', 'name', '会话', 'description', '会话、消息与管理能力', 'packageName', 'site.addzero.biz.system.agent.conversation'),
            jsonb_build_object('featureCode', 'response', 'name', 'Responses', 'description', 'Responses 协议、流事件与持久化', 'packageName', 'site.addzero.biz.system.agent.response'),
            jsonb_build_object('featureCode', 'context', 'name', '上下文', 'description', '页面上下文快照与资源引用', 'packageName', 'site.addzero.biz.system.agent.context'),
            jsonb_build_object('featureCode', 'definition', 'name', '定义', 'description', '智能体定义与发现', 'packageName', 'site.addzero.biz.system.agent.definition'),
            jsonb_build_object('featureCode', 'provider', 'name', '供应商', 'description', '模型供应商连接与凭据', 'packageName', 'site.addzero.biz.system.agent.provider'),
            jsonb_build_object('featureCode', 'tool', 'name', '工具', 'description', '工具注册、授权、确认与执行', 'packageName', 'site.addzero.biz.system.agent.tool')
        ),
        true
    )
WHERE library.id = (
    SELECT definition.id
    FROM lowcode_definition definition
    WHERE definition.code = 'system-agent'
);
