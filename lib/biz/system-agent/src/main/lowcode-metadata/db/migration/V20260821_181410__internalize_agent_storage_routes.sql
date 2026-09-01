WITH route_data(model_code, package_name, class_name, path) AS (
    VALUES
      ('agentConversationItem', 'site.addzero.biz.system.agent.conversation', 'StoredAgentConversationItem', '/agent-internal/conversation-item'),
      ('agentMessage', 'site.addzero.biz.system.agent.conversation', 'StoredAgentMessage', '/agent-internal/message'),
      ('agentDefinition', 'site.addzero.biz.system.agent.definition', 'StoredAgentDefinition', '/agent-internal/definition'),
      ('agentProviderSettings', 'site.addzero.biz.system.agent.provider', 'StoredAgentProviderSettings', '/agent-internal/provider-settings'),
      ('agentResponse', 'site.addzero.biz.system.agent.response', 'StoredAgentResponse', '/agent-internal/response'),
      ('agentContextSnapshot', 'site.addzero.biz.system.agent.context', 'StoredAgentContextSnapshot', '/agent-internal/context-snapshot'),
      ('agentToolCall', 'site.addzero.biz.system.agent.tool', 'StoredAgentToolCall', '/agent-internal/tool-call')
)
UPDATE lowcode_model model
SET route_config = jsonb_build_object(
        'packageName', route_data.package_name,
        'qualifiedName', route_data.package_name || '.generated.entity.' || route_data.class_name,
        'className', route_data.class_name,
        'path', route_data.path,
        'generateController', false,
        'authenticated', true,
        'aliasPaths', '[]'::JSONB,
        'fetchPaths', '[]'::JSONB,
        'excludePaths', '[]'::JSONB,
        'enabledOperations', '[]'::JSONB,
        'properties', '[]'::JSONB,
        'queryFields', '[]'::JSONB
    ),
    update_time = TIMESTAMP '2026-08-21 18:14:10'
FROM route_data
WHERE model.model_code = route_data.model_code;

WITH type_move(old_name, new_name) AS (
    VALUES
      ('site.addzero.biz.system.agent.context.StoredAgentContextSnapshot',
       'site.addzero.biz.system.agent.context.generated.entity.StoredAgentContextSnapshot'),
      ('site.addzero.biz.system.agent.conversation.StoredAgentConversation',
       'site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversation'),
      ('site.addzero.biz.system.agent.conversation.StoredAgentConversationItem',
       'site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversationItem'),
      ('site.addzero.biz.system.agent.conversation.StoredAgentMessage',
       'site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentMessage'),
      ('site.addzero.biz.system.agent.definition.StoredAgentDefinition',
       'site.addzero.biz.system.agent.definition.generated.entity.StoredAgentDefinition'),
      ('site.addzero.biz.system.agent.provider.StoredAgentProviderSettings',
       'site.addzero.biz.system.agent.provider.generated.entity.StoredAgentProviderSettings'),
      ('site.addzero.biz.system.agent.response.StoredAgentResponse',
       'site.addzero.biz.system.agent.response.generated.entity.StoredAgentResponse'),
      ('site.addzero.biz.system.agent.tool.StoredAgentToolCall',
       'site.addzero.biz.system.agent.tool.generated.entity.StoredAgentToolCall')
), rewritten AS (
    SELECT dto.id,
           type_move.old_name,
           type_move.new_name
    FROM lowcode_dto dto
    JOIN type_move ON dto.fields::TEXT LIKE '%' || type_move.old_name || '%'
)
UPDATE lowcode_dto dto
SET fields = replace(dto.fields::TEXT, rewritten.old_name, rewritten.new_name)::JSONB,
    update_time = TIMESTAMP '2026-08-21 18:14:10'
FROM rewritten
WHERE dto.id = rewritten.id;

WITH type_move(old_name, new_name) AS (
    VALUES
      ('site.addzero.biz.system.agent.context.StoredAgentContextSnapshot',
       'site.addzero.biz.system.agent.context.generated.entity.StoredAgentContextSnapshot'),
      ('site.addzero.biz.system.agent.conversation.StoredAgentConversation',
       'site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversation'),
      ('site.addzero.biz.system.agent.conversation.StoredAgentConversationItem',
       'site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversationItem'),
      ('site.addzero.biz.system.agent.conversation.StoredAgentMessage',
       'site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentMessage'),
      ('site.addzero.biz.system.agent.definition.StoredAgentDefinition',
       'site.addzero.biz.system.agent.definition.generated.entity.StoredAgentDefinition'),
      ('site.addzero.biz.system.agent.provider.StoredAgentProviderSettings',
       'site.addzero.biz.system.agent.provider.generated.entity.StoredAgentProviderSettings'),
      ('site.addzero.biz.system.agent.response.StoredAgentResponse',
       'site.addzero.biz.system.agent.response.generated.entity.StoredAgentResponse'),
      ('site.addzero.biz.system.agent.tool.StoredAgentToolCall',
       'site.addzero.biz.system.agent.tool.generated.entity.StoredAgentToolCall')
), rewritten AS (
    SELECT contract.id,
           type_move.old_name,
           type_move.new_name
    FROM lowcode_api_contract contract
    JOIN type_move ON contract.operations::TEXT LIKE '%' || type_move.old_name || '%'
)
UPDATE lowcode_api_contract contract
SET operations = replace(contract.operations::TEXT, rewritten.old_name, rewritten.new_name)::JSONB,
    update_time = TIMESTAMP '2026-08-21 18:14:10'
FROM rewritten
WHERE contract.id = rewritten.id;
