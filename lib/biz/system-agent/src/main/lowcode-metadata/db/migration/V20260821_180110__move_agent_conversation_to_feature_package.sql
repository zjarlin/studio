-- 会话实体已迁入 conversation 功能包，生成服务应引用新位置。
UPDATE lowcode_model
SET package_name = 'site.addzero.biz.system.agent.conversation',
    entity_config = jsonb_set(
        entity_config,
        '{sourceQualifiedName}',
        to_jsonb('site.addzero.biz.system.agent.conversation.StoredAgentConversation'::TEXT),
        false
    ),
    route_config = jsonb_set(
        jsonb_set(
            route_config,
            '{packageName}',
            to_jsonb('site.addzero.biz.system.agent.conversation'::TEXT),
            false
        ),
        '{qualifiedName}',
        to_jsonb('site.addzero.biz.system.agent.conversation.StoredAgentConversation'::TEXT),
        false
    ),
    update_time = TIMESTAMP '2026-08-21 18:01:10'
WHERE model_code = 'agentConversation';
