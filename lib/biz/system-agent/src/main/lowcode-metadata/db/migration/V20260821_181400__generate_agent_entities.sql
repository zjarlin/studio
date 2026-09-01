WITH model_data(
    id, model_code, name, package_name, class_name, table_name, entity_config, route_config, remark
) AS (
    VALUES
      (-202608211814001, 'agentConversation', '智能体会话',
       'site.addzero.biz.system.agent.conversation', 'StoredAgentConversation', 'platform_agent_conversation',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY","TENANT"]}'::JSONB,
       '{"packageName":"site.addzero.biz.system.agent.conversation","qualifiedName":"site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversation","className":"StoredAgentConversation","description":"智能体会话内部持久化能力。","path":"/agent/conversations","generateController":false,"authenticated":true,"aliasPaths":[],"fetchPaths":[],"excludePaths":[],"enabledOperations":["CREATE","UPDATE","DELETE_LIST","GET","LIST_BY_CONDITION"],"properties":[],"queryFields":[]}'::JSONB,
       '会话实体和 CRUD Service 由元数据生成。'),
      (-202608211814002, 'agentConversationItem', '会话条目',
       'site.addzero.biz.system.agent.conversation', 'StoredAgentConversationItem', 'platform_agent_conversation_item',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY"]}'::JSONB,
       NULL, 'Responses 会话条目实体由元数据生成。'),
      (-202608211814003, 'agentMessage', '会话消息',
       'site.addzero.biz.system.agent.conversation', 'StoredAgentMessage', 'platform_agent_message',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY"]}'::JSONB,
       NULL, '会话消息实体由元数据生成。'),
      (-202608211814004, 'agentDefinition', '智能体定义',
       'site.addzero.biz.system.agent.definition', 'StoredAgentDefinition', 'platform_agent_definition',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY"]}'::JSONB,
       NULL, '智能体定义实体由元数据生成。'),
      (-202608211814005, 'agentProviderSettings', '供应商设置',
       'site.addzero.biz.system.agent.provider', 'StoredAgentProviderSettings', 'platform_agent_provider_settings',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY"]}'::JSONB,
       NULL, '供应商设置实体由元数据生成。'),
      (-202608211814006, 'agentResponse', '智能体响应',
       'site.addzero.biz.system.agent.response', 'StoredAgentResponse', 'platform_agent_response',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY","TENANT"]}'::JSONB,
       NULL, 'Responses 持久化实体由元数据生成。'),
      (-202608211814007, 'agentContextSnapshot', '上下文快照',
       'site.addzero.biz.system.agent.context', 'StoredAgentContextSnapshot', 'platform_agent_context_snapshot',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY","TENANT"]}'::JSONB,
       NULL, '不可变页面上下文快照实体由元数据生成。'),
      (-202608211814008, 'agentToolCall', '工具调用',
       'site.addzero.biz.system.agent.tool', 'StoredAgentToolCall', 'platform_agent_tool_call',
       '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY","TENANT"]}'::JSONB,
       NULL, '待确认和待回传工具调用实体由元数据生成。')
)
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, route_config, remark
)
SELECT
    model_data.id, TIMESTAMP '2026-08-21 18:14:00', TIMESTAMP '2026-08-21 18:14:00',
    model_data.model_code, model_data.name, model_data.package_name, model_data.class_name,
    model_data.table_name, 'ENTITY', 1, 1, ':lib:biz:system-agent',
    model_data.entity_config, model_data.route_config, model_data.remark
FROM model_data
ON CONFLICT (model_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    table_name = EXCLUDED.table_name,
    model_type = EXCLUDED.model_type,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    target_module = EXCLUDED.target_module,
    entity_config = EXCLUDED.entity_config,
    route_config = EXCLUDED.route_config,
    remark = EXCLUDED.remark;

WITH field_data(
    model_code, order_no, field_code, label, kotlin_type, db_column, required, serialized, natural_key
) AS (
    VALUES
      ('agentConversation', 1, 'externalId', '公共会话标识', 'String', 'external_id', true, false, true),
      ('agentConversation', 2, 'title', '会话标题', 'String', 'title', true, false, false),
      ('agentConversation', 3, 'modelId', '模型标识', 'String', 'model_id', false, false, false),
      ('agentConversation', 4, 'status', '会话状态', 'Int', 'status', true, false, false),
      ('agentConversation', 5, 'metadata', '会话元数据', 'Map<String, String>', 'metadata', true, true, false),

      ('agentConversationItem', 1, 'itemId', '条目标识', 'String', 'item_id', true, false, true),
      ('agentConversationItem', 2, 'payload', '条目内容', 'tools.jackson.databind.JsonNode', 'payload', true, true, false),

      ('agentMessage', 1, 'messageId', '消息标识', 'String', 'message_id', true, false, false),
      ('agentMessage', 2, 'role', '消息角色', 'site.addzero.biz.system.agent.conversation.AgentMessageRole', 'role', true, false, false),
      ('agentMessage', 3, 'payload', '消息内容', 'site.addzero.biz.system.agent.conversation.AgentMessagePayload', 'payload', true, true, false),

      ('agentDefinition', 1, 'agentCode', '智能体标识', 'String', 'agent_code', true, false, false),
      ('agentDefinition', 2, 'name', '名称', 'String', 'name', true, false, false),
      ('agentDefinition', 3, 'modelCode', '模型编码', 'String', 'model_code', true, false, false),
      ('agentDefinition', 4, 'instructions', '指令', 'String', 'instructions', true, false, false),
      ('agentDefinition', 5, 'toolCodes', '工具编码', 'List<String>', 'tool_codes', true, true, false),
      ('agentDefinition', 6, 'temperature', '温度', 'Double', 'temperature', false, false, false),
      ('agentDefinition', 7, 'maxOutputTokens', '最大输出令牌数', 'Int', 'max_output_tokens', false, false, false),
      ('agentDefinition', 8, 'structuredOutput', '结构化输出', 'site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput', 'structured_output', true, true, false),
      ('agentDefinition', 9, 'status', '状态', 'Int', 'status', true, false, false),
      ('agentDefinition', 10, 'version', '版本', 'Int', 'version', true, false, false),
      ('agentDefinition', 11, 'description', '说明', 'String', 'description', false, false, false),

      ('agentProviderSettings', 1, 'providerCode', '供应商标识', 'String', 'provider_code', true, false, false),
      ('agentProviderSettings', 2, 'baseUrl', '服务地址', 'String', 'base_url', true, false, false),
      ('agentProviderSettings', 3, 'encryptedApiKey', '加密凭据', 'String', 'encrypted_api_key', true, false, false),

      ('agentResponse', 1, 'responseId', '响应标识', 'String', 'response_id', true, false, true),
      ('agentResponse', 2, 'status', '响应状态', 'site.addzero.biz.system.agent.response.AgentResponseStatus', 'status', true, false, false),
      ('agentResponse', 3, 'background', '后台执行', 'Boolean', 'background', true, false, false),
      ('agentResponse', 4, 'stored', '是否持久化', 'Boolean', 'is_stored', true, false, false),
      ('agentResponse', 5, 'payload', '响应内容', 'site.addzero.biz.system.agent.response.AgentResponse', 'payload', true, true, false),

      ('agentContextSnapshot', 1, 'snapshotId', '快照标识', 'String', 'snapshot_id', true, false, true),
      ('agentContextSnapshot', 2, 'scene', '场景', 'String', 'scene', true, false, false),
      ('agentContextSnapshot', 3, 'payload', '上下文内容', 'site.addzero.biz.system.agent.context.StoredAgentContextSnapshotPayload', 'payload', true, true, false),
      ('agentContextSnapshot', 4, 'expiresAt', '过期时间', 'LocalDateTime', 'expires_at', true, false, false),

      ('agentToolCall', 1, 'callId', '调用标识', 'String', 'call_id', true, false, true),
      ('agentToolCall', 2, 'responseId', '响应标识', 'String', 'response_id', true, false, false),
      ('agentToolCall', 3, 'functionItemId', '函数条目标识', 'String', 'function_item_id', true, false, false),
      ('agentToolCall', 4, 'providerCallId', '供应商调用标识', 'String', 'provider_call_id', true, false, false),
      ('agentToolCall', 5, 'toolName', '工具名称', 'String', 'tool_name', true, false, false),
      ('agentToolCall', 6, 'arguments', '参数', 'String', 'arguments_json', true, false, false),
      ('agentToolCall', 7, 'handling', '处理方式', 'site.addzero.biz.system.agent.tool.AgentFunctionCallHandling', 'handling', true, false, false),
      ('agentToolCall', 8, 'status', '状态', 'site.addzero.biz.system.agent.tool.StoredAgentToolCallStatus', 'status', true, false, false),
      ('agentToolCall', 9, 'contextSnapshotId', '上下文快照标识', 'String', 'context_snapshot_id', false, false, false),
      ('agentToolCall', 10, 'output', '工具输出', 'String', 'output', false, false, false),
      ('agentToolCall', 11, 'expiresAt', '过期时间', 'LocalDateTime', 'expires_at', true, false, false)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized, natural_key
)
SELECT
    -202608211814000 - row_number() OVER (ORDER BY field_data.model_code, field_data.order_no),
    TIMESTAMP '2026-08-21 18:14:00', TIMESTAMP '2026-08-21 18:14:00',
    model.id, field_data.order_no, field_data.field_code, field_data.label, field_data.kotlin_type,
    field_data.db_column, field_data.required, false, false, '', field_data.serialized, field_data.natural_key
FROM field_data
JOIN lowcode_model model ON model.model_code = field_data.model_code
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control,
    serialized = EXCLUDED.serialized,
    natural_key = EXCLUDED.natural_key;

WITH relation_data(
    id, model_code, order_no, relation_code, label, target_model_code, required
) AS (
    VALUES
      (-202608211814101, 'agentConversationItem', 20, 'conversation', '所属会话', 'agentConversation', true),
      (-202608211814102, 'agentMessage', 20, 'conversation', '所属会话', 'agentConversation', true),
      (-202608211814103, 'agentResponse', 20, 'conversation', '所属会话', 'agentConversation', false),
      (-202608211814104, 'agentToolCall', 20, 'conversation', '所属会话', 'agentConversation', false)
)
INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, required, list_visible, form_visible, dissociate_action
)
SELECT
    relation_data.id, TIMESTAMP '2026-08-21 18:14:00', TIMESTAMP '2026-08-21 18:14:00',
    source.id, relation_data.order_no, relation_data.relation_code, relation_data.label, 'MANY_TO_ONE',
    target.id, 'conversation_id', relation_data.required, false, false, 'NONE'
FROM relation_data
JOIN lowcode_model source ON source.model_code = relation_data.model_code
JOIN lowcode_model target ON target.model_code = relation_data.target_model_code
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    dissociate_action = EXCLUDED.dissociate_action;
