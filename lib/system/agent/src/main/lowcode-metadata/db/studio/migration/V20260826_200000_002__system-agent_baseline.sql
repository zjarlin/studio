INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700003,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:11:30",
        "display_name": "智能体服务",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700003,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
            },
            "description": "智能体定义、供应商、会话、响应、上下文和工具。",
            "scanPackage": "site.addzero.biz.system.agent",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero.biz.system.agent",
            "schemaVersion": 3,
            "runtimeDependencies": [
            ],
            "applicationSelectable": true,
            "supportedIdentityModes": [
                "EXTERNAL_JWT",
                "LOCAL"
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_feature
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_feature, $code_studio_baseline$
[
    {
        "id": -202608221200052,
        "name": "工具",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700003,
        "create_time": "2026-08-22T12:00:00",
        "description": "工具注册、授权、确认与执行。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "tool"
    },
    {
        "id": -202608221200051,
        "name": "Responses",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700003,
        "create_time": "2026-08-22T12:00:00",
        "description": "Responses 协议、流事件与持久化。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "response"
    },
    {
        "id": -202608221200050,
        "name": "供应商",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700003,
        "create_time": "2026-08-22T12:00:00",
        "description": "模型供应商连接与凭据。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "provider"
    },
    {
        "id": -202608221200049,
        "name": "定义",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700003,
        "create_time": "2026-08-22T12:00:00",
        "description": "智能体定义与发现。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "definition"
    },
    {
        "id": -202608221200048,
        "name": "会话",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700003,
        "create_time": "2026-08-22T12:00:00",
        "description": "会话、消息与管理能力。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "conversation"
    },
    {
        "id": -202608221200047,
        "name": "上下文",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700003,
        "create_time": "2026-08-22T12:00:00",
        "description": "页面上下文快照与资源引用。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "context"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -202608211814008,
        "name": "工具调用",
        "remark": "待确认和待回传工具调用实体由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentToolCall",
        "feature_id": -202608221200052,
        "model_code": "agentToolCall",
        "model_type": "ENTITY",
        "table_name": "platform_agent_tool_call",
        "create_time": "2026-08-21T18:14:00",
        "update_time": "2026-08-21T18:14:10",
        "route_config": {
            "path": "/agent-internal/tool-call",
            "className": "StoredAgentToolCall",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY",
                "TENANT"
            ],
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608211814007,
        "name": "上下文快照",
        "remark": "不可变页面上下文快照实体由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentContextSnapshot",
        "feature_id": -202608221200047,
        "model_code": "agentContextSnapshot",
        "model_type": "ENTITY",
        "table_name": "platform_agent_context_snapshot",
        "create_time": "2026-08-21T18:14:00",
        "update_time": "2026-08-21T18:14:10",
        "route_config": {
            "path": "/agent-internal/context-snapshot",
            "className": "StoredAgentContextSnapshot",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY",
                "TENANT"
            ],
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608211814006,
        "name": "智能体响应",
        "remark": "Responses 持久化实体由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentResponse",
        "feature_id": -202608221200051,
        "model_code": "agentResponse",
        "model_type": "ENTITY",
        "table_name": "platform_agent_response",
        "create_time": "2026-08-21T18:14:00",
        "update_time": "2026-08-21T18:14:10",
        "route_config": {
            "path": "/agent-internal/response",
            "className": "StoredAgentResponse",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY",
                "TENANT"
            ],
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608211814005,
        "name": "供应商设置",
        "remark": "供应商设置实体由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentProviderSettings",
        "feature_id": -202608221200050,
        "model_code": "agentProviderSettings",
        "model_type": "ENTITY",
        "table_name": "platform_agent_provider_settings",
        "create_time": "2026-08-21T18:14:00",
        "update_time": "2026-08-21T18:14:10",
        "route_config": {
            "path": "/agent-internal/provider-settings",
            "className": "StoredAgentProviderSettings",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608211814004,
        "name": "智能体定义",
        "remark": "智能体定义实体由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentDefinition",
        "feature_id": -202608221200049,
        "model_code": "agentDefinition",
        "model_type": "ENTITY",
        "table_name": "platform_agent_definition",
        "create_time": "2026-08-21T18:14:00",
        "update_time": "2026-08-21T18:14:10",
        "route_config": {
            "path": "/agent-internal/definition",
            "className": "StoredAgentDefinition",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608211814003,
        "name": "会话消息",
        "remark": "会话消息实体由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentMessage",
        "feature_id": -202608221200048,
        "model_code": "agentMessage",
        "model_type": "ENTITY",
        "table_name": "platform_agent_message",
        "create_time": "2026-08-21T18:14:00",
        "update_time": "2026-08-21T18:14:10",
        "route_config": {
            "path": "/agent-internal/message",
            "className": "StoredAgentMessage",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608211814002,
        "name": "会话条目",
        "remark": "Responses 会话条目实体由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentConversationItem",
        "feature_id": -202608221200048,
        "model_code": "agentConversationItem",
        "model_type": "ENTITY",
        "table_name": "platform_agent_conversation_item",
        "create_time": "2026-08-21T18:14:00",
        "update_time": "2026-08-21T18:14:10",
        "route_config": {
            "path": "/agent-internal/conversation-item",
            "className": "StoredAgentConversationItem",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608210091001,
        "name": "智能体会话",
        "remark": "会话实体和 CRUD Service 由元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "StoredAgentConversation",
        "feature_id": -202608221200048,
        "model_code": "agentConversation",
        "model_type": "ENTITY",
        "table_name": "platform_agent_conversation",
        "create_time": "2026-08-21T09:10:00",
        "update_time": "2026-08-21T18:14:00",
        "route_config": {
            "path": "/agent/conversations",
            "className": "StoredAgentConversation",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "智能体会话内部持久化能力。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION"
            ],
            "generateController": false
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY",
                "TENANT"
            ],
            "sourceMode": "GENERATED"
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_field
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_field, $code_studio_baseline$
[
    {
        "id": -202608211814034,
        "label": "调用标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 1,
        "required": true,
        "db_column": "call_id",
        "dict_code": null,
        "field_code": "callId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": true,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814035,
        "label": "响应标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 2,
        "required": true,
        "db_column": "response_id",
        "dict_code": null,
        "field_code": "responseId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814036,
        "label": "函数条目标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 3,
        "required": true,
        "db_column": "function_item_id",
        "dict_code": null,
        "field_code": "functionItemId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814037,
        "label": "供应商调用标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 4,
        "required": true,
        "db_column": "provider_call_id",
        "dict_code": null,
        "field_code": "providerCallId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814038,
        "label": "工具名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 5,
        "required": true,
        "db_column": "tool_name",
        "dict_code": null,
        "field_code": "toolName",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814039,
        "label": "参数",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 6,
        "required": true,
        "db_column": "arguments_json",
        "dict_code": null,
        "field_code": "arguments",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814040,
        "label": "处理方式",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 7,
        "required": true,
        "db_column": "handling",
        "dict_code": null,
        "field_code": "handling",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.tool.AgentFunctionCallHandling",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814041,
        "label": "状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 8,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.tool.StoredAgentToolCallStatus",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814042,
        "label": "上下文快照标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 9,
        "required": false,
        "db_column": "context_snapshot_id",
        "dict_code": null,
        "field_code": "contextSnapshotId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814043,
        "label": "工具输出",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 10,
        "required": false,
        "db_column": "output",
        "dict_code": null,
        "field_code": "output",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814044,
        "label": "过期时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 11,
        "required": true,
        "db_column": "expires_at",
        "dict_code": null,
        "field_code": "expiresAt",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814001,
        "label": "快照标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814007,
        "order_no": 1,
        "required": true,
        "db_column": "snapshot_id",
        "dict_code": null,
        "field_code": "snapshotId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": true,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814002,
        "label": "场景",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814007,
        "order_no": 2,
        "required": true,
        "db_column": "scene",
        "dict_code": null,
        "field_code": "scene",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814003,
        "label": "上下文内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814007,
        "order_no": 3,
        "required": true,
        "db_column": "payload",
        "dict_code": null,
        "field_code": "payload",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.context.StoredAgentContextSnapshotPayload",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814004,
        "label": "过期时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814007,
        "order_no": 4,
        "required": true,
        "db_column": "expires_at",
        "dict_code": null,
        "field_code": "expiresAt",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814029,
        "label": "响应标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814006,
        "order_no": 1,
        "required": true,
        "db_column": "response_id",
        "dict_code": null,
        "field_code": "responseId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": true,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814030,
        "label": "响应状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814006,
        "order_no": 2,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.response.AgentResponseStatus",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814031,
        "label": "后台执行",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814006,
        "order_no": 3,
        "required": true,
        "db_column": "background",
        "dict_code": null,
        "field_code": "background",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814032,
        "label": "是否持久化",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814006,
        "order_no": 4,
        "required": true,
        "db_column": "is_stored",
        "dict_code": null,
        "field_code": "stored",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814033,
        "label": "响应内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814006,
        "order_no": 5,
        "required": true,
        "db_column": "payload",
        "dict_code": null,
        "field_code": "payload",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.response.AgentResponse",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814026,
        "label": "供应商标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814005,
        "order_no": 1,
        "required": true,
        "db_column": "provider_code",
        "dict_code": null,
        "field_code": "providerCode",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814027,
        "label": "服务地址",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814005,
        "order_no": 2,
        "required": true,
        "db_column": "base_url",
        "dict_code": null,
        "field_code": "baseUrl",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814028,
        "label": "加密凭据",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814005,
        "order_no": 3,
        "required": true,
        "db_column": "encrypted_api_key",
        "dict_code": null,
        "field_code": "encryptedApiKey",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814012,
        "label": "智能体标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 1,
        "required": true,
        "db_column": "agent_code",
        "dict_code": null,
        "field_code": "agentCode",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814013,
        "label": "名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 2,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814014,
        "label": "模型编码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 3,
        "required": true,
        "db_column": "model_code",
        "dict_code": null,
        "field_code": "modelCode",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814015,
        "label": "指令",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 4,
        "required": true,
        "db_column": "instructions",
        "dict_code": null,
        "field_code": "instructions",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814016,
        "label": "工具编码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 5,
        "required": true,
        "db_column": "tool_codes",
        "dict_code": null,
        "field_code": "toolCodes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814017,
        "label": "温度",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 6,
        "required": false,
        "db_column": "temperature",
        "dict_code": null,
        "field_code": "temperature",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "Double",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814018,
        "label": "最大输出令牌数",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 7,
        "required": false,
        "db_column": "max_output_tokens",
        "dict_code": null,
        "field_code": "maxOutputTokens",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814019,
        "label": "结构化输出",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 8,
        "required": true,
        "db_column": "structured_output",
        "dict_code": null,
        "field_code": "structuredOutput",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814020,
        "label": "状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 9,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814021,
        "label": "版本",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 10,
        "required": true,
        "db_column": "version",
        "dict_code": null,
        "field_code": "version",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814022,
        "label": "说明",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814004,
        "order_no": 11,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814023,
        "label": "消息标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814003,
        "order_no": 1,
        "required": true,
        "db_column": "message_id",
        "dict_code": null,
        "field_code": "messageId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814024,
        "label": "消息角色",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814003,
        "order_no": 2,
        "required": true,
        "db_column": "role",
        "dict_code": null,
        "field_code": "role",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.conversation.AgentMessageRole",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814025,
        "label": "消息内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814003,
        "order_no": 3,
        "required": true,
        "db_column": "payload",
        "dict_code": null,
        "field_code": "payload",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "site.addzero.biz.system.agent.conversation.AgentMessagePayload",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814010,
        "label": "条目标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814002,
        "order_no": 1,
        "required": true,
        "db_column": "item_id",
        "dict_code": null,
        "field_code": "itemId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "String",
        "natural_key": true,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608211814011,
        "label": "条目内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608211814002,
        "order_no": 2,
        "required": true,
        "db_column": "payload",
        "dict_code": null,
        "field_code": "payload",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T18:14:00",
        "kotlin_type": "tools.jackson.databind.JsonNode",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210091101,
        "label": "公共会话标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210091001,
        "order_no": 1,
        "required": true,
        "db_column": "external_id",
        "dict_code": null,
        "field_code": "externalId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T09:10:00",
        "kotlin_type": "String",
        "natural_key": true,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210091102,
        "label": "会话标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210091001,
        "order_no": 2,
        "required": true,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T09:10:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210091103,
        "label": "模型标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210091001,
        "order_no": 3,
        "required": false,
        "db_column": "model_id",
        "dict_code": null,
        "field_code": "modelId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T09:10:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210091104,
        "label": "会话状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210091001,
        "order_no": 4,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T09:10:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210091105,
        "label": "会话元数据",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210091001,
        "order_no": 5,
        "required": true,
        "db_column": "metadata",
        "dict_code": null,
        "field_code": "metadata",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T09:10:00",
        "kotlin_type": "Map<String, String>",
        "natural_key": false,
        "update_time": "2026-08-21T18:14:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_relation
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_relation, $code_studio_baseline$
[
    {
        "id": -202608211814104,
        "label": "所属会话",
        "creator": null,
        "updater": null,
        "model_id": -202608211814008,
        "order_no": 20,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T18:14:00",
        "join_column": "conversation_id",
        "update_time": "2026-08-21T18:14:00",
        "form_visible": false,
        "list_visible": false,
        "relation_code": "conversation",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -202608210091001,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -202608211814103,
        "label": "所属会话",
        "creator": null,
        "updater": null,
        "model_id": -202608211814006,
        "order_no": 20,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T18:14:00",
        "join_column": "conversation_id",
        "update_time": "2026-08-21T18:14:00",
        "form_visible": false,
        "list_visible": false,
        "relation_code": "conversation",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -202608210091001,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -202608211814102,
        "label": "所属会话",
        "creator": null,
        "updater": null,
        "model_id": -202608211814003,
        "order_no": 20,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T18:14:00",
        "join_column": "conversation_id",
        "update_time": "2026-08-21T18:14:00",
        "form_visible": false,
        "list_visible": false,
        "relation_code": "conversation",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -202608210091001,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -202608211814101,
        "label": "所属会话",
        "creator": null,
        "updater": null,
        "model_id": -202608211814002,
        "order_no": 20,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T18:14:00",
        "join_column": "conversation_id",
        "update_time": "2026-08-21T18:14:00",
        "form_visible": false,
        "list_visible": false,
        "relation_code": "conversation",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -202608210091001,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608201500001,
        "kind": "STRUCTURE",
        "name": "Agent 工具集合",
        "fields": [
            {
                "name": "registry",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "ai.koog.agents.core.tools.ToolRegistry"
                },
                "sourcePath": "registry",
                "description": "注册表",
                "nullability": "NON_NULL"
            },
            {
                "name": "policies",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "kotlin.String"
                        },
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.tool.AgentToolPolicy"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "sourcePath": "policies",
                "description": "策略集合",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "agentToolSet",
        "class_name": "AgentToolSet",
        "feature_id": -202608221200052,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T15:00:00",
        "description": "由 DTO 编译器生成的工具注册表与策略集合。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_api_contract
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_api_contract, $code_studio_baseline$
[
    {
        "id": -202608211816003,
        "name": "Agent Responses 执行服务",
        "path": "/agent-internal/responses",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "AgentResponsesService",
        "feature_id": -202608221200051,
        "operations": [
            {
                "name": "创建响应",
                "path": "/agent-internal/responses/create",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "request",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponseCreateRequest"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "请求参数"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    },
                    {
                        "name": "events",
                        "schema": {
                            "kotlinType": {
                                "nullable": true,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponseEventSink"
                            }
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "事件集合"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponse"
                        }
                    },
                    "required": true
                },
                "operationCode": "create",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "读取响应",
                "path": "/agent-internal/responses/retrieve",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "responseId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "响应编号"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponse"
                        }
                    },
                    "required": true
                },
                "operationCode": "retrieve",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "取消响应",
                "path": "/agent-internal/responses/cancel",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "responseId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "响应编号"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponse"
                        }
                    },
                    "required": true
                },
                "operationCode": "cancel",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "创建 Responses 会话",
                "path": "/agent-internal/responses/create-conversation",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "request",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.response.AgentConversationCreateRequest"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "请求参数"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.response.AgentConversation"
                        }
                    },
                    "required": true
                },
                "operationCode": "createConversation",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T18:16:00",
        "description": "由 Responses 协议适配器调用的执行、查询、取消和会话创建能力。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "agentResponses",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608211816002,
        "name": "Agent 会话服务",
        "path": "/agent-internal/conversation",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "AgentConversationService",
        "feature_id": -202608221200048,
        "operations": [
            {
                "name": "读取供应商设置",
                "path": "/agent-internal/conversation/settings",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentProviderSettingsView"
                        }
                    },
                    "required": true
                },
                "operationCode": "settings",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新供应商设置",
                "path": "/agent-internal/conversation/update-settings",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentProviderSettingsCommand"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentProviderSettingsView"
                        }
                    },
                    "required": true
                },
                "operationCode": "updateSettings",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "读取可用模型",
                "path": "/agent-internal/conversation/models",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.system.agent.provider.AgentProviderModel"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "models",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "读取会话",
                "path": "/agent-internal/conversation/list",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentConversationSummary"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "conversations",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "创建会话",
                "path": "/agent-internal/conversation/create",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentConversationCreateCommand"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int64"
                    },
                    "required": true
                },
                "operationCode": "createConversation",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新会话模型",
                "path": "/agent-internal/conversation/update-model",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentConversationModelCommand"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "updateConversationModel",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "删除会话",
                "path": "/agent-internal/conversation/delete",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "ids",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                    {
                                        "nullable": false,
                                        "arguments": [
                                        ],
                                        "qualifiedName": "kotlin.Long"
                                    }
                                ],
                                "qualifiedName": "kotlin.collections.List"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "编号集合"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "deleteConversations",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "读取会话消息",
                "path": "/agent-internal/conversation/messages",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "conversationId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "会话编号"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentMessage"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "messages",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T18:16:00",
        "description": "管理模型供应商设置、模型目录、会话和消息。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "agentConversation",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608211816001,
        "name": "Agent 上下文快照服务",
        "path": "/agent-internal/context-snapshot",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "AgentContextSnapshotService",
        "feature_id": -202608221200047,
        "operations": [
            {
                "name": "创建上下文快照",
                "path": "/agent-internal/context-snapshot/create",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "request",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.context.AgentContextSnapshotCreateRequest"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "请求参数"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.context.AgentContextSnapshot"
                        }
                    },
                    "required": true
                },
                "operationCode": "create",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "解析上下文快照",
                "path": "/agent-internal/context-snapshot/resolve",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "snapshotId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "快照编号"
                    },
                    {
                        "name": "actor",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作人"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot"
                        }
                    },
                    "required": true
                },
                "operationCode": "resolve",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T18:16:00",
        "description": "创建和解析调用者隔离的短期页面上下文快照。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "agentContextSnapshot",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_runtime_contract
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_runtime_contract, $code_studio_baseline$
[
    {
        "contract_key": "CONTRACT:agentContextSnapshot",
        "route_config": null,
        "contributor_id": "${contributorId}",
        "contract_config": {
            "name": "Agent 上下文快照服务",
            "path": "/agent-internal/context-snapshot",
            "className": "AgentContextSnapshotService",
            "dtoSchemas": [],
            "operations": [
                {
                    "name": "创建上下文快照",
                    "path": "/agent-internal/context-snapshot/create",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "request",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.context.AgentContextSnapshotCreateRequest"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "请求参数"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.context.AgentContextSnapshot"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "create",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "解析上下文快照",
                    "path": "/agent-internal/context-snapshot/resolve",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "snapshotId",
                            "schema": {
                                "type": "string",
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": null,
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "快照编号"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "resolve",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                }
            ],
            "description": "创建和解析调用者隔离的短期页面上下文快照。",
            "packageName": "site.addzero.biz.system.agent.context",
            "contractCode": "agentContextSnapshot",
            "targetModule": ":lib:biz:system-agent",
            "agentExposure": {
                "operations": {}
            },
            "featurePackageName": "site.addzero.biz.system.agent.context"
        }
    },
    {
        "contract_key": "CONTRACT:agentConversation",
        "route_config": null,
        "contributor_id": "${contributorId}",
        "contract_config": {
            "name": "Agent 会话服务",
            "path": "/agent-internal/conversation",
            "className": "AgentConversationService",
            "dtoSchemas": [],
            "operations": [
                {
                    "name": "读取会话",
                    "path": "/agent-internal/conversation/list",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                    {
                                        "nullable": false,
                                        "arguments": [],
                                        "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentConversationSummary"
                                    }
                                ],
                                "qualifiedName": "kotlin.collections.List"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "conversations",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "创建会话",
                    "path": "/agent-internal/conversation/create",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "command",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentConversationCreateCommand"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "命令"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": "integer",
                            "items": null,
                            "oneOf": [],
                            "format": "int64",
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": null,
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "createConversation",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "删除会话",
                    "path": "/agent-internal/conversation/delete",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "ids",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [
                                        {
                                            "nullable": false,
                                            "arguments": [],
                                            "qualifiedName": "kotlin.Long"
                                        }
                                    ],
                                    "qualifiedName": "kotlin.collections.List"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "编号集合"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": "boolean",
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": null,
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "deleteConversations",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "读取会话消息",
                    "path": "/agent-internal/conversation/messages",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "conversationId",
                            "schema": {
                                "type": "integer",
                                "items": null,
                                "oneOf": [],
                                "format": "int64",
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": null,
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "会话编号"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                    {
                                        "nullable": false,
                                        "arguments": [],
                                        "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentMessage"
                                    }
                                ],
                                "qualifiedName": "kotlin.collections.List"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "messages",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "读取可用模型",
                    "path": "/agent-internal/conversation/models",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                    {
                                        "nullable": false,
                                        "arguments": [],
                                        "qualifiedName": "site.addzero.biz.system.agent.provider.AgentProviderModel"
                                    }
                                ],
                                "qualifiedName": "kotlin.collections.List"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "models",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "读取供应商设置",
                    "path": "/agent-internal/conversation/settings",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentProviderSettingsView"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "settings",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "更新会话模型",
                    "path": "/agent-internal/conversation/update-model",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "command",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentConversationModelCommand"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "命令"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": "boolean",
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": null,
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "updateConversationModel",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "更新供应商设置",
                    "path": "/agent-internal/conversation/update-settings",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "command",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentProviderSettingsCommand"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "命令"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentProviderSettingsView"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "updateSettings",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                }
            ],
            "description": "管理模型供应商设置、模型目录、会话和消息。",
            "packageName": "site.addzero.biz.system.agent.conversation",
            "contractCode": "agentConversation",
            "targetModule": ":lib:biz:system-agent",
            "agentExposure": {
                "operations": {}
            },
            "featurePackageName": "site.addzero.biz.system.agent.conversation"
        }
    },
    {
        "contract_key": "CONTRACT:agentResponses",
        "route_config": null,
        "contributor_id": "${contributorId}",
        "contract_config": {
            "name": "Agent Responses 执行服务",
            "path": "/agent-internal/responses",
            "className": "AgentResponsesService",
            "dtoSchemas": [],
            "operations": [
                {
                    "name": "取消响应",
                    "path": "/agent-internal/responses/cancel",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "responseId",
                            "schema": {
                                "type": "string",
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": null,
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "响应编号"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponse"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "cancel",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "创建响应",
                    "path": "/agent-internal/responses/create",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "request",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponseCreateRequest"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "请求参数"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        },
                        {
                            "name": "events",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": true,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponseEventSink"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": false,
                            "description": "事件集合"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponse"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "create",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "创建 Responses 会话",
                    "path": "/agent-internal/responses/create-conversation",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "request",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.response.AgentConversationCreateRequest"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "请求参数"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.response.AgentConversation"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "createConversation",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                },
                {
                    "name": "读取响应",
                    "path": "/agent-internal/responses/retrieve",
                    "method": "POST",
                    "transport": "INTERNAL",
                    "parameters": [
                        {
                            "name": "responseId",
                            "schema": {
                                "type": "string",
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": null,
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "响应编号"
                        },
                        {
                            "name": "actor",
                            "schema": {
                                "type": null,
                                "items": null,
                                "oneOf": [],
                                "format": null,
                                "typeRef": null,
                                "required": [],
                                "enumValues": [],
                                "kotlinType": {
                                    "nullable": false,
                                    "arguments": [],
                                    "qualifiedName": "site.addzero.biz.system.agent.conversation.AgentActor"
                                },
                                "properties": {},
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "操作人"
                        }
                    ],
                    "permission": null,
                    "suspending": true,
                    "callContext": false,
                    "description": null,
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": null,
                            "items": null,
                            "oneOf": [],
                            "format": null,
                            "typeRef": null,
                            "required": [],
                            "enumValues": [],
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [],
                                "qualifiedName": "site.addzero.biz.system.agent.response.AgentResponse"
                            },
                            "properties": {},
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": null
                    },
                    "authenticated": true,
                    "operationCode": "retrieve",
                    "implementation": "SERVICE_ONLY",
                    "responseEnvelope": true
                }
            ],
            "description": "由 Responses 协议适配器调用的执行、查询、取消和会话创建能力。",
            "packageName": "site.addzero.biz.system.agent.response",
            "contractCode": "agentResponses",
            "targetModule": ":lib:biz:system-agent",
            "agentExposure": {
                "operations": {}
            },
            "featurePackageName": "site.addzero.biz.system.agent.response"
        }
    },
    {
        "contract_key": "MODEL:agentContextSnapshot",
        "route_config": {
            "path": "/agent-internal/context-snapshot",
            "tree": null,
            "excel": null,
            "className": "StoredAgentContextSnapshot",
            "modelCode": "agentContextSnapshot",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "租户编号。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "snapshotId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "快照标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "scene",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "场景",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "payload",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "上下文内容",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "expiresAt",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "过期时间",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                }
            ],
            "description": null,
            "displayName": "上下文快照",
            "packageName": "site.addzero.biz.system.agent.context",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.context.generated.entity.StoredAgentContextSnapshot",
            "customOperations": [],
            "enabledOperations": [],
            "featurePackageName": "site.addzero.biz.system.agent.context",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    },
    {
        "contract_key": "MODEL:agentConversation",
        "route_config": {
            "path": "/agent/conversations",
            "tree": null,
            "excel": null,
            "className": "StoredAgentConversation",
            "modelCode": "agentConversation",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "租户编号。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "externalId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "公共会话标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "title",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "会话标题",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "modelId",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "模型标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "会话状态",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "metadata",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "会话元数据",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                }
            ],
            "description": "智能体会话内部持久化能力。",
            "displayName": "智能体会话",
            "packageName": "site.addzero.biz.system.agent.conversation",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversation",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION",
                "UPDATE"
            ],
            "featurePackageName": "site.addzero.biz.system.agent.conversation",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    },
    {
        "contract_key": "MODEL:agentConversationItem",
        "route_config": {
            "path": "/agent-internal/conversation-item",
            "tree": null,
            "excel": null,
            "className": "StoredAgentConversationItem",
            "modelCode": "agentConversationItem",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "itemId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "条目标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "payload",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "条目内容",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversation",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversationId",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话编号",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": "conversation",
                    "referenceTargetModelCode": "agentConversation"
                }
            ],
            "description": null,
            "displayName": "会话条目",
            "packageName": "site.addzero.biz.system.agent.conversation",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversationItem",
            "customOperations": [],
            "enabledOperations": [],
            "featurePackageName": "site.addzero.biz.system.agent.conversation",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    },
    {
        "contract_key": "MODEL:agentDefinition",
        "route_config": {
            "path": "/agent-internal/definition",
            "tree": null,
            "excel": null,
            "className": "StoredAgentDefinition",
            "modelCode": "agentDefinition",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "agentCode",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "智能体标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "名称",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "modelCode",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "模型编码",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "instructions",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "指令",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "toolCodes",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "工具编码",
                    "arrayItemType": "string",
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "temperature",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "温度",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "maxOutputTokens",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "最大输出令牌数",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "structuredOutput",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "结构化输出",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "状态",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "version",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "版本",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "description",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "说明",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                }
            ],
            "description": null,
            "displayName": "智能体定义",
            "packageName": "site.addzero.biz.system.agent.definition",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.definition.generated.entity.StoredAgentDefinition",
            "customOperations": [],
            "enabledOperations": [],
            "featurePackageName": "site.addzero.biz.system.agent.definition",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    },
    {
        "contract_key": "MODEL:agentMessage",
        "route_config": {
            "path": "/agent-internal/message",
            "tree": null,
            "excel": null,
            "className": "StoredAgentMessage",
            "modelCode": "agentMessage",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "messageId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "消息标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "role",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "消息角色",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "payload",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "消息内容",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversation",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversationId",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话编号",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": "conversation",
                    "referenceTargetModelCode": "agentConversation"
                }
            ],
            "description": null,
            "displayName": "会话消息",
            "packageName": "site.addzero.biz.system.agent.conversation",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentMessage",
            "customOperations": [],
            "enabledOperations": [],
            "featurePackageName": "site.addzero.biz.system.agent.conversation",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    },
    {
        "contract_key": "MODEL:agentProviderSettings",
        "route_config": {
            "path": "/agent-internal/provider-settings",
            "tree": null,
            "excel": null,
            "className": "StoredAgentProviderSettings",
            "modelCode": "agentProviderSettings",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "providerCode",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "供应商标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "baseUrl",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "服务地址",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "encryptedApiKey",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "加密凭据",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                }
            ],
            "description": null,
            "displayName": "供应商设置",
            "packageName": "site.addzero.biz.system.agent.provider",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.provider.generated.entity.StoredAgentProviderSettings",
            "customOperations": [],
            "enabledOperations": [],
            "featurePackageName": "site.addzero.biz.system.agent.provider",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    },
    {
        "contract_key": "MODEL:agentResponse",
        "route_config": {
            "path": "/agent-internal/response",
            "tree": null,
            "excel": null,
            "className": "StoredAgentResponse",
            "modelCode": "agentResponse",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "租户编号。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "responseId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "响应标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "status",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "响应状态",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "background",
                    "type": "boolean",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "后台执行",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "stored",
                    "type": "boolean",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "是否持久化",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "payload",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "响应内容",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversation",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversationId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话编号",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": "conversation",
                    "referenceTargetModelCode": "agentConversation"
                }
            ],
            "description": null,
            "displayName": "智能体响应",
            "packageName": "site.addzero.biz.system.agent.response",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.response.generated.entity.StoredAgentResponse",
            "customOperations": [],
            "enabledOperations": [],
            "featurePackageName": "site.addzero.biz.system.agent.response",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    },
    {
        "contract_key": "MODEL:agentToolCall",
        "route_config": {
            "path": "/agent-internal/tool-call",
            "tree": null,
            "excel": null,
            "className": "StoredAgentToolCall",
            "modelCode": "agentToolCall",
            "aliasPaths": [],
            "dtoSchemas": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": true,
                    "description": "主键。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新时间。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "更新人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "创建人。",
                    "arrayItemType": null,
                    "createWritable": false,
                    "dictionaryCode": null,
                    "updateWritable": false,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "租户编号。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "callId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "调用标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "responseId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "响应标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "functionItemId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "函数条目标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "providerCallId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "供应商调用标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "toolName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "工具名称",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "arguments",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "参数",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "handling",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "处理方式",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "status",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "状态",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "contextSnapshotId",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "上下文快照标识",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "output",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "工具输出",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "expiresAt",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "过期时间",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversation",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "conversationId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [],
                    "identifier": false,
                    "description": "所属会话编号",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": "conversation",
                    "referenceTargetModelCode": "agentConversation"
                }
            ],
            "description": null,
            "displayName": "工具调用",
            "packageName": "site.addzero.biz.system.agent.tool",
            "queryFields": [],
            "excludePaths": [],
            "agentExposure": {
                "operations": {}
            },
            "authenticated": true,
            "defaultOrders": [],
            "discriminator": null,
            "qualifiedName": "site.addzero.biz.system.agent.tool.generated.entity.StoredAgentToolCall",
            "customOperations": [],
            "enabledOperations": [],
            "featurePackageName": "site.addzero.biz.system.agent.tool",
            "generateController": false
        },
        "contributor_id": "${contributorId}",
        "contract_config": null
    }
]
$code_studio_baseline$::jsonb);
