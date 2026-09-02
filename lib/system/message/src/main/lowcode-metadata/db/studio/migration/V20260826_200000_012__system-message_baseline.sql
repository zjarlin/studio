INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700012,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:12:50",
        "display_name": "消息",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700012,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "menuPathPrefixes": [
                    "/system/messages/notice",
                    "/system/messages/notify"
                ],
                "dictionaryTypePrefixes": [
                    "system_notice_",
                    "system_notify_"
                ]
            },
            "description": "站内通知和消息模板。",
            "scanPackage": "site.addzero.biz.system.message",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero.biz.system",
            "schemaVersion": 3,
            "runtimeDependencies": [
            ],
            "applicationSelectable": true,
            "supportedIdentityModes": [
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
        "id": -202608221200005,
        "name": "消息通知",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700012,
        "create_time": "2026-08-22T12:00:00",
        "description": "通知公告、消息模板和用户消息。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "message"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5036,
        "name": "用户消息",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "UserMessage",
        "feature_id": -202608221200005,
        "model_code": "userMessage",
        "model_type": "ENTITY",
        "table_name": "system_user_message",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:06:00",
        "route_config": {
            "path": "/system/user-message",
            "tree": null,
            "excel": null,
            "className": "UserMessage",
            "aliasPaths": [
                "/system/notify-message"
            ],
            "fetchPaths": [
                "readStatus",
                "user.*",
                "user.currentAreaId",
                "user.deptIds",
                "user.depts.name"
            ],
            "properties": [
                {
                    "name": "content",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "creator",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "params",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "readStatus",
                    "type": "boolean",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": "system_user_message_read_status"
                },
                {
                    "name": "readTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "sourceId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "title",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "type",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": "system_user_message_type"
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "updater",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "urgentStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": "system_notice_level"
                },
                {
                    "name": "user",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": null,
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "content",
                    "parameterName": "content",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "createTime",
                    "parameterName": "createTime",
                    "endParameterName": null
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "readStatus",
                    "parameterName": "readStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "readTime",
                    "parameterName": "readTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "sourceId",
                    "parameterName": "sourceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "title",
                    "parameterName": "title",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "type",
                    "parameterName": "type",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "urgentStatus",
                    "parameterName": "urgentStatus",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "user.password"
            ],
            "enabledOperations": [
                "CREATE",
                "DELETE",
                "DELETE_LIST",
                "LIST_BY_CONDITION",
                "SIMPLE_LIST",
                "UPDATE",
                "UPSERT"
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5035,
        "name": "通知模板",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "NotifyTemplate",
        "feature_id": -202608221200005,
        "model_code": "notifyTemplate",
        "model_type": "ENTITY",
        "table_name": "system_notify_template",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:06:00",
        "route_config": {
            "path": "/system/notify-template",
            "tree": null,
            "excel": null,
            "className": "NotifyTemplate",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "code",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": "system_user_message_type"
                },
                {
                    "name": "content",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "creator",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "params",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "remark",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": "common_status"
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "updater",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": null,
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "code",
                    "parameterName": "code",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "content",
                    "parameterName": "content",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "createTime",
                    "parameterName": "createTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "name",
                    "parameterName": "name",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "remark",
                    "parameterName": "remark",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "status",
                    "parameterName": "status",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
                "CREATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION",
                "PAGE",
                "SIMPLE_LIST",
                "UPDATE",
                "UPSERT"
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5034,
        "name": "通知公告",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "Notice",
        "feature_id": -202608221200005,
        "model_code": "notice",
        "model_type": "ENTITY",
        "table_name": "system_notice",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-14T16:10:00",
        "route_config": {
            "path": "/system/notice",
            "tree": null,
            "excel": null,
            "className": "Notice",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "deptIds",
                "depts.*",
                "publishStatus",
                "roleIds",
                "roles.*",
                "userIds",
                "users.*"
            ],
            "properties": [
                {
                    "name": "content",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "内容。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "creator",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deptIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "接收部门编号。",
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "depts",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "按部门接收。",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "endTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "生效结束时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "level",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "级别：普通、重要或紧急。",
                    "arrayItemType": null,
                    "dictionaryCode": "system_notice_level"
                },
                {
                    "name": "messageType",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "消息类型：通知或公告。",
                    "arrayItemType": null,
                    "dictionaryCode": "system_notice_type"
                },
                {
                    "name": "publishStatus",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "发布状态，0 为未发布，1 为已发布。",
                    "arrayItemType": null,
                    "dictionaryCode": "system_notice_publish_status"
                },
                {
                    "name": "publishedTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "发布时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "publisherDept",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "发布部门。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "roleIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "接收角色编号。",
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "roles",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "按角色接收。",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "startTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "生效开始时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "所属租户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "title",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "标题。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "updater",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "指定接收用户编号。",
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "users",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "指定接收用户。",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                }
            ],
            "description": "通知公告。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "内容。",
                    "propertyName": "content",
                    "parameterName": "content",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "createTime",
                    "parameterName": "createTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "生效结束时间。",
                    "propertyName": "endTime",
                    "parameterName": "endTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "级别：普通、重要或紧急。",
                    "propertyName": "level",
                    "parameterName": "level",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "消息类型：通知或公告。",
                    "propertyName": "messageType",
                    "parameterName": "messageType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "STATE_SWITCH",
                    "required": false,
                    "stateCases": [
                        {
                            "operator": "IS_NOT_NULL",
                            "expression": "",
                            "parameterValue": "1"
                        },
                        {
                            "operator": "IS_NULL",
                            "expression": "",
                            "parameterValue": "0"
                        }
                    ],
                    "description": "发布状态，0 为未发布，1 为已发布。",
                    "propertyName": "publishedTime",
                    "parameterName": "publishStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "发布时间。",
                    "propertyName": "publishedTime",
                    "parameterName": "publishedTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "发布部门。",
                    "propertyName": "publisherDept",
                    "parameterName": "publisherDept",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "生效开始时间。",
                    "propertyName": "startTime",
                    "parameterName": "startTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "标题。",
                    "propertyName": "title",
                    "parameterName": "title",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "users.password"
            ],
            "enabledOperations": [
                "CREATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION",
                "PAGE",
                "SIMPLE_LIST",
                "UPDATE",
                "UPSERT"
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_field
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_field, $code_studio_baseline$
[
    {
        "id": -700119,
        "label": "消息内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 1,
        "required": false,
        "db_column": "content",
        "dict_code": null,
        "field_code": "content",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700120,
        "label": "已读状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 2,
        "required": true,
        "db_column": "read_status",
        "dict_code": "system_user_message_read_status",
        "field_code": "readStatus",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700121,
        "label": "已读时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 3,
        "required": false,
        "db_column": "read_time",
        "dict_code": null,
        "field_code": "readTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700122,
        "label": "来源编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 4,
        "required": false,
        "db_column": "source_id",
        "dict_code": null,
        "field_code": "sourceId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700123,
        "label": "租户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 5,
        "required": false,
        "db_column": "tenant_id",
        "dict_code": null,
        "field_code": "tenantId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700124,
        "label": "消息标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 6,
        "required": false,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700125,
        "label": "消息类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 7,
        "required": true,
        "db_column": "type",
        "dict_code": "system_user_message_type",
        "field_code": "type",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700126,
        "label": "紧急程度",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 8,
        "required": false,
        "db_column": "urgent_status",
        "dict_code": "system_notice_level",
        "field_code": "urgentStatus",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081414501,
        "label": "消息参数",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 90,
        "required": false,
        "db_column": "params",
        "dict_code": null,
        "field_code": "params",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T14:50:00",
        "kotlin_type": "Map<String, String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700127,
        "label": "模板编码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 1,
        "required": true,
        "db_column": "code",
        "dict_code": "system_user_message_type",
        "field_code": "code",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700128,
        "label": "模板内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 2,
        "required": true,
        "db_column": "content",
        "dict_code": null,
        "field_code": "content",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700129,
        "label": "模板名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 3,
        "required": false,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700130,
        "label": "备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 4,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700131,
        "label": "状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 5,
        "required": true,
        "db_column": "status",
        "dict_code": "common_status",
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400135,
        "label": "模板参数",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 7,
        "required": false,
        "db_column": "params",
        "dict_code": null,
        "field_code": "params",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:06:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700132,
        "label": "内容",
        "remark": "内容。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 1,
        "required": false,
        "db_column": "content",
        "dict_code": null,
        "field_code": "content",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700133,
        "label": "生效结束时间",
        "remark": "生效结束时间。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 2,
        "required": false,
        "db_column": "end_time",
        "dict_code": null,
        "field_code": "endTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700134,
        "label": "级别：普通、重要或紧急",
        "remark": "级别：普通、重要或紧急。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 3,
        "required": false,
        "db_column": "level",
        "dict_code": "system_notice_level",
        "field_code": "level",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700135,
        "label": "消息类型：通知或公告",
        "remark": "消息类型：通知或公告。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 4,
        "required": true,
        "db_column": "message_type",
        "dict_code": "system_notice_type",
        "field_code": "messageType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700136,
        "label": "发布状态，0 为未发布，1 为已发布",
        "remark": "发布状态，0 为未发布，1 为已发布。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 5,
        "required": true,
        "db_column": "publish_status",
        "dict_code": "system_notice_publish_status",
        "field_code": "publishStatus",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700137,
        "label": "发布时间",
        "remark": "发布时间。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 6,
        "required": false,
        "db_column": "published_time",
        "dict_code": null,
        "field_code": "publishedTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700138,
        "label": "发布部门",
        "remark": "发布部门。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 7,
        "required": false,
        "db_column": "publisher_dept",
        "dict_code": null,
        "field_code": "publisherDept",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700139,
        "label": "生效开始时间",
        "remark": "生效开始时间。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 8,
        "required": false,
        "db_column": "start_time",
        "dict_code": null,
        "field_code": "startTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700140,
        "label": "所属租户编号",
        "remark": "所属租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 9,
        "required": false,
        "db_column": "tenant_id",
        "dict_code": null,
        "field_code": "tenantId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700141,
        "label": "标题",
        "remark": "标题。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 10,
        "required": true,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query, $code_studio_baseline$
[
    {
        "id": -800108,
        "label": "消息内容",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 1,
        "query_code": "content",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800109,
        "label": "已读状态",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 2,
        "query_code": "readStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800110,
        "label": "已读时间",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 3,
        "query_code": "readTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800111,
        "label": "来源编号",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 4,
        "query_code": "sourceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800112,
        "label": "消息标题",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 5,
        "query_code": "title",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800113,
        "label": "消息类型",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 6,
        "query_code": "type",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800114,
        "label": "紧急程度",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 7,
        "query_code": "urgentStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800115,
        "label": "模板编码",
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 1,
        "query_code": "code",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800116,
        "label": "模板内容",
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 2,
        "query_code": "content",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800117,
        "label": "模板名称",
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 3,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800118,
        "label": "备注",
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 4,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800119,
        "label": "状态",
        "creator": null,
        "updater": null,
        "model_id": -5035,
        "order_no": 5,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:06:00"
    },
    {
        "id": -800120,
        "label": "内容。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 1,
        "query_code": "content",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800121,
        "label": "生效结束时间。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 2,
        "query_code": "endTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800122,
        "label": "级别：普通、重要或紧急。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 3,
        "query_code": "level",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800123,
        "label": "消息类型：通知或公告。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 4,
        "query_code": "messageType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800124,
        "label": "发布状态，0 为未发布，1 为已发布。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 5,
        "query_code": "publishStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800125,
        "label": "发布时间。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 6,
        "query_code": "publishedTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800126,
        "label": "发布部门。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 7,
        "query_code": "publisherDept",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800127,
        "label": "生效开始时间。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 8,
        "query_code": "startTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800128,
        "label": "标题。",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 9,
        "query_code": "title",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query_condition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query_condition, $code_studio_baseline$
[
    {
        "id": -900120,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800128,
        "field_code": "title",
        "param_name": "title",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900121,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800127,
        "field_code": "startTime",
        "param_name": "startTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900122,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800126,
        "field_code": "publisherDept",
        "param_name": "publisherDept",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900123,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800125,
        "field_code": "publishedTime",
        "param_name": "publishedTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -20260818185400,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800124,
        "field_code": "publishedTime",
        "param_name": "publishStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T18:54:00",
        "update_time": null,
        "query_operator": "NULL_STATE"
    },
    {
        "id": -900124,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800123,
        "field_code": "messageType",
        "param_name": "messageType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900125,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800122,
        "field_code": "level",
        "param_name": "level",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900126,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800121,
        "field_code": "endTime",
        "param_name": "endTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900127,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800120,
        "field_code": "content",
        "param_name": "content",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900115,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800119,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900116,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800118,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900117,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800117,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900118,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800116,
        "field_code": "content",
        "param_name": "content",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900119,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800115,
        "field_code": "code",
        "param_name": "code",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900108,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800114,
        "field_code": "urgentStatus",
        "param_name": "urgentStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900109,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800113,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900110,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800112,
        "field_code": "title",
        "param_name": "title",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900111,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800111,
        "field_code": "sourceId",
        "param_name": "sourceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900112,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800110,
        "field_code": "readTime",
        "param_name": "readTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900113,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800109,
        "field_code": "readStatus",
        "param_name": "readStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900114,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800108,
        "field_code": "content",
        "param_name": "content",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_relation
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_relation, $code_studio_baseline$
[
    {
        "id": -2026081414401,
        "label": "接收用户",
        "creator": null,
        "updater": null,
        "model_id": -5036,
        "order_no": 100,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:40:00",
        "join_column": "user_id",
        "update_time": "2026-08-25T12:06:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "user",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414402,
        "label": "接收用户",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": "system_notice_scope",
        "create_time": "2026-08-14T14:40:00",
        "join_column": null,
        "update_time": "2026-08-25T12:06:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "users",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "notice_id",
        "join_table_filter_column": "scope_type",
        "join_table_filter_values": [
            "notice_user"
        ],
        "join_table_inverse_column": "scope_id"
    },
    {
        "id": -2026081414403,
        "label": "接收部门",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": "system_notice_scope",
        "create_time": "2026-08-14T14:40:00",
        "join_column": null,
        "update_time": "2026-08-25T12:06:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "depts",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5045,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "notice_id",
        "join_table_filter_column": "scope_type",
        "join_table_filter_values": [
            "notice_dept"
        ],
        "join_table_inverse_column": "scope_id"
    },
    {
        "id": -2026081414404,
        "label": "接收角色",
        "creator": null,
        "updater": null,
        "model_id": -5034,
        "order_no": 102,
        "required": false,
        "mapped_by": null,
        "join_table": "system_notice_scope",
        "create_time": "2026-08-14T14:40:00",
        "join_column": null,
        "update_time": "2026-08-25T12:06:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "roles",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5047,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "notice_id",
        "join_table_filter_column": "scope_type",
        "join_table_filter_values": [
            "notice_role"
        ],
        "join_table_inverse_column": "scope_id"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_group
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_group, $code_studio_baseline$
[
    {
        "id": -202608201210001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200005,
        "group_code": "messageConstants",
        "create_time": "2026-08-20T12:10:00",
        "description": "消息通知功能使用的业务常量。",
        "object_name": "MessageConstants",
        "update_time": "2026-08-20T12:10:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201211001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "INT",
        "create_time": "2026-08-20T12:10:00",
        "description": "已启用的系统用户状态。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "ENABLED_STATUS",
        "constant_value": "1",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:10:00",
        "description": "通知公告中的公告消息类型。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "ANNOUNCEMENT_TYPE",
        "constant_value": "announcement",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "LONG",
        "create_time": "2026-08-20T12:10:00",
        "description": "未指定租户时使用的平台租户编号。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "DEFAULT_TENANT_ID",
        "constant_value": "0",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "INT",
        "create_time": "2026-08-20T12:10:00",
        "description": "通知公告不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "NOTICE_NOT_FOUND_ERROR_CODE",
        "constant_value": "1002000999",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211005,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:10:00",
        "description": "用户导入完成通知的消息类型。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "USER_IMPORT_MESSAGE_TYPE",
        "constant_value": "notice",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211006,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 60,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:10:00",
        "description": "查询全部消息类型时使用的筛选值。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "ALL_MESSAGE_TYPE",
        "constant_value": "all",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211007,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 70,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:10:00",
        "description": "平台超级管理员角色编码。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "SUPER_ADMIN_ROLE_CODE",
        "constant_value": "super_admin",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211008,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 80,
        "value_type": "INT",
        "create_time": "2026-08-20T12:10:00",
        "description": "消息通知通用业务错误码。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "COMMON_BUSINESS_ERROR_CODE",
        "constant_value": "1002000999",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211009,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 90,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:10:00",
        "description": "巡检业务消息类型。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "INSPECTION_MESSAGE_TYPE",
        "constant_value": "inspection",
        "constant_group_id": -202608201210001
    },
    {
        "id": -202608201211010,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 100,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:10:00",
        "description": "用户消息类型字典编码。",
        "update_time": "2026-08-20T12:10:00",
        "constant_name": "USER_MESSAGE_TYPE_DICTIONARY_CODE",
        "constant_value": "system_user_message_type",
        "constant_group_id": -202608201210001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608202137007,
        "kind": "STRUCTURE",
        "name": "消息页签统计状态",
        "fields": [
            {
                "name": "existingTypes",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "kotlin.String"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Set"
                },
                "sourcePath": "existingTypes",
                "description": "已存在类型集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "unreadByType",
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
                            "qualifiedName": "kotlin.Long"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "sourcePath": "unreadByType",
                "description": "按类型统计的未读数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "messageTabState",
        "class_name": "MessageTabState",
        "feature_id": -202608221200005,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "构造消息页签时使用的内部统计状态。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202137006,
        "kind": "STRUCTURE",
        "name": "模板通知发布参数",
        "fields": [
            {
                "name": "userId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "userId",
                "description": "用户编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "templateCode",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "templateCode",
                "description": "模板编码",
                "nullability": "NON_NULL"
            },
            {
                "name": "sourceId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "sourceId",
                "description": "来源编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "title",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "title",
                "description": "标题",
                "nullability": "NULLABLE"
            },
            {
                "name": "templateParams",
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
                            "nullable": true,
                            "arguments": [
                            ],
                            "qualifiedName": "kotlin.Any"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "sourcePath": "templateParams",
                "description": "模板参数",
                "nullability": "NON_NULL"
            },
            {
                "name": "actorUserId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "actorUserId",
                "description": "操作用户编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "tenantId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "tenantId",
                "description": "租户编号",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "notifyMessagePublish",
        "class_name": "NotifyMessagePublishInput",
        "feature_id": -202608221200005,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "在当前事务中发布模板通知的内部输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202137005,
        "kind": "OUTPUT",
        "name": "消息页签输出",
        "fields": [
            {
                "name": "type",
                "schema": {
                    "type": "string",
                    "description": "消息类型。"
                },
                "sourcePath": "type",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "system_user_message_type"
                            }
                        ],
                        "qualifiedName": "site.addzero.dictionary.translation.Dict",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "消息类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "unreadCount",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "未读数量。"
                },
                "sourcePath": "unreadCount",
                "description": "未读数量。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "messageTabOutput",
        "class_name": "MessageTabOutput",
        "feature_id": -202608221200005,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "用户消息类型页签。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202137004,
        "kind": "OUTPUT",
        "name": "用户消息分页输出",
        "fields": [
            {
                "name": "list",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "userMessageOutput"
                        }
                    },
                    "description": "消息列表。"
                },
                "sourcePath": "list",
                "description": "消息列表。",
                "nullability": "NON_NULL"
            },
            {
                "name": "total",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "总条数。"
                },
                "sourcePath": "total",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "CLASS",
                                "name": "using",
                                "value": "tools.jackson.databind.ser.std.ToStringSerializer"
                            }
                        ],
                        "qualifiedName": "tools.jackson.databind.annotation.JsonSerialize",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "总条数。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userMessagePageOutput",
        "class_name": "UserMessagePageOutput",
        "feature_id": -202608221200005,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "用户消息分页响应。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202137003,
        "kind": "OUTPUT",
        "name": "用户消息输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "消息编号。"
                },
                "sourcePath": "id",
                "description": "消息编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "createTime",
                "schema": {
                    "type": "string",
                    "format": "date-time",
                    "description": "创建时间。"
                },
                "sourcePath": "createTime",
                "description": "创建时间。",
                "nullability": "NON_NULL"
            },
            {
                "name": "updateTime",
                "schema": {
                    "type": "string",
                    "format": "date-time",
                    "description": "更新时间。"
                },
                "sourcePath": "updateTime",
                "description": "更新时间。",
                "nullability": "NULLABLE"
            },
            {
                "name": "updater",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "更新用户编号。"
                },
                "sourcePath": "updater",
                "description": "更新用户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "creator",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "创建用户编号。"
                },
                "sourcePath": "creator",
                "description": "创建用户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "tenantId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "租户编号。"
                },
                "sourcePath": "tenantId",
                "description": "租户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "user",
                "schema": {
                    "typeRef": {
                        "dtoCode": "",
                        "modelCode": "systemUser"
                    },
                    "description": "接收用户。"
                },
                "sourcePath": "user",
                "description": "接收用户。",
                "nullability": "NULLABLE"
            },
            {
                "name": "type",
                "schema": {
                    "type": "string",
                    "description": "消息类型。"
                },
                "sourcePath": "type",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "system_user_message_type"
                            }
                        ],
                        "qualifiedName": "site.addzero.dictionary.translation.Dict",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "消息类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "sourceId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "来源编号。"
                },
                "sourcePath": "sourceId",
                "description": "来源编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "urgentStatus",
                "schema": {
                    "type": "string",
                    "description": "紧急程度。"
                },
                "sourcePath": "urgentStatus",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "system_notice_level"
                            }
                        ],
                        "qualifiedName": "site.addzero.dictionary.translation.Dict",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "紧急程度。",
                "nullability": "NULLABLE"
            },
            {
                "name": "title",
                "schema": {
                    "type": "string",
                    "description": "消息标题。"
                },
                "sourcePath": "title",
                "description": "消息标题。",
                "nullability": "NULLABLE"
            },
            {
                "name": "content",
                "schema": {
                    "type": "string",
                    "description": "消息内容。"
                },
                "sourcePath": "content",
                "description": "消息内容。",
                "nullability": "NULLABLE"
            },
            {
                "name": "params",
                "schema": {
                    "type": "object",
                    "description": "消息参数。"
                },
                "sourcePath": "params",
                "description": "消息参数。",
                "nullability": "NULLABLE"
            },
            {
                "name": "readTime",
                "schema": {
                    "type": "string",
                    "format": "date-time",
                    "description": "读取时间。"
                },
                "sourcePath": "readTime",
                "description": "读取时间。",
                "nullability": "NULLABLE"
            },
            {
                "name": "publisherDeptNames",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "string"
                    },
                    "description": "发布部门名称。"
                },
                "sourcePath": "publisherDeptNames",
                "description": "发布部门名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "recipientDeptNames",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "string"
                    },
                    "description": "接收部门名称。"
                },
                "sourcePath": "recipientDeptNames",
                "description": "接收部门名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "readStatus",
                "schema": {
                    "type": "boolean",
                    "description": "已读状态。"
                },
                "sourcePath": "readStatus",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "system_user_message_read_status"
                            }
                        ],
                        "qualifiedName": "site.addzero.dictionary.translation.Dict",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "已读状态。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userMessageOutput",
        "class_name": "UserMessageOutput",
        "feature_id": -202608221200005,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "用户站内消息响应。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202137002,
        "kind": "INPUT",
        "name": "用户消息分页输入",
        "fields": [
            {
                "name": "userId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "当前用户编号。"
                },
                "sourcePath": "userId",
                "description": "当前用户编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "tenantId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "访问租户编号。"
                },
                "sourcePath": "tenantId",
                "description": "访问租户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "types",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "string"
                    },
                    "description": "消息类型筛选。"
                },
                "sourcePath": "types",
                "description": "消息类型筛选。",
                "nullability": "NULLABLE"
            },
            {
                "name": "keyword",
                "schema": {
                    "type": "string",
                    "description": "消息关键字。"
                },
                "sourcePath": "keyword",
                "description": "消息关键字。",
                "nullability": "NULLABLE"
            },
            {
                "name": "readStatus",
                "schema": {
                    "type": "boolean",
                    "description": "已读状态。"
                },
                "sourcePath": "readStatus",
                "description": "已读状态。",
                "nullability": "NULLABLE"
            },
            {
                "name": "createTimeStart",
                "schema": {
                    "type": "string",
                    "format": "date-time",
                    "description": "创建时间起点。"
                },
                "sourcePath": "createTimeStart",
                "description": "创建时间起点。",
                "nullability": "NULLABLE"
            },
            {
                "name": "createTimeEnd",
                "schema": {
                    "type": "string",
                    "format": "date-time",
                    "description": "创建时间终点。"
                },
                "sourcePath": "createTimeEnd",
                "description": "创建时间终点。",
                "nullability": "NULLABLE"
            },
            {
                "name": "pageNo",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "页码。"
                },
                "sourcePath": "pageNo",
                "description": "页码。",
                "nullability": "NON_NULL"
            },
            {
                "name": "pageSize",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "每页条数；-1 表示全部。"
                },
                "sourcePath": "pageSize",
                "description": "每页条数；-1 表示全部。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userMessagePageInput",
        "class_name": "UserMessagePageInput",
        "feature_id": -202608221200005,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "解析用户消息查询参数后的分页输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202137001,
        "kind": "INPUT",
        "name": "模板通知发送输入",
        "fields": [
            {
                "name": "userId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "接收用户编号。"
                },
                "sourcePath": "userId",
                "description": "接收用户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "templateCode",
                "schema": {
                    "type": "string",
                    "description": "消息模板编码。"
                },
                "sourcePath": "templateCode",
                "description": "消息模板编码。",
                "nullability": "NULLABLE"
            },
            {
                "name": "templateParams",
                "schema": {
                    "type": "object",
                    "description": "模板参数。"
                },
                "sourcePath": "templateParams",
                "description": "模板参数。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_MAP"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "notifyTemplateSendInput",
        "class_name": "NotifyTemplateSendInput",
        "feature_id": -202608221200005,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "按模板发送站内通知的输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608200830001,
        "kind": "INPUT",
        "name": "按角色发布站内消息命令",
        "fields": [
            {
                "name": "roleCodes",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "string"
                    }
                },
                "sourcePath": "roleCodes",
                "description": "角色编码集合",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notEmpty",
                        "message": "角色消息接收角色不能为空"
                    },
                    {
                        "code": "noBlankElements",
                        "message": "角色编码不能为空"
                    }
                ]
            },
            {
                "name": "type",
                "schema": {
                    "type": "string"
                },
                "sourcePath": "type",
                "description": "类型",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "消息类型不能为空"
                    }
                ]
            },
            {
                "name": "sourceId",
                "schema": {
                    "type": "integer",
                    "format": "int64"
                },
                "sourcePath": "sourceId",
                "description": "来源编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "title",
                "schema": {
                    "type": "string"
                },
                "sourcePath": "title",
                "description": "标题",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "消息标题不能为空"
                    }
                ]
            },
            {
                "name": "content",
                "schema": {
                    "type": "string"
                },
                "sourcePath": "content",
                "description": "内容",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "消息内容不能为空"
                    }
                ]
            },
            {
                "name": "params",
                "schema": {
                    "type": "object"
                },
                "sourcePath": "params",
                "description": "参数集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "urgentStatus",
                "schema": {
                    "type": "string"
                },
                "sourcePath": "urgentStatus",
                "description": "紧急状态",
                "nullability": "NULLABLE"
            },
            {
                "name": "actorUserId",
                "schema": {
                    "type": "integer",
                    "format": "int64"
                },
                "sourcePath": "actorUserId",
                "description": "操作用户编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "tenantId",
                "schema": {
                    "type": "integer",
                    "format": "int64"
                },
                "sourcePath": "tenantId",
                "description": "租户编号",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "roleMessagePublish",
        "class_name": "RoleMessagePublishCommand",
        "feature_id": -202608221200005,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T08:30:00",
        "description": "在调用方当前事务内向角色成员发布站内消息。",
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
        "id": -202608202137102,
        "name": "通知公告发布服务",
        "path": "/system/notice",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "NoticePublishingService",
        "feature_id": -202608221200005,
        "operations": [
            {
                "name": "发布通知公告",
                "path": "/system/notice/publish",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "编号。"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "notice"
                        }
                    },
                    "required": true
                },
                "operationCode": "publish",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "发布通知公告并创建用户消息。",
        "update_time": "2026-08-25T12:06:00",
        "contract_code": "noticePublishing",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608202137101,
        "name": "消息应用服务",
        "path": "/system/user-message",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "MessageApplicationService",
        "feature_id": -202608221200005,
        "operations": [
            {
                "name": "分页查询用户消息",
                "path": "/system/user-message/page",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "userMessagePageInput"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "userMessagePageOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "findPage",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询单条用户消息",
                "path": "/system/user-message/get",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "编号。"
                    },
                    {
                        "name": "userId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户编号。"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号。"
                    },
                    {
                        "name": "types",
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "string"
                            }
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "消息类型集合。"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "userMessageOutput"
                        }
                    },
                    "required": false
                },
                "operationCode": "findMessage",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询消息页签",
                "path": "/system/user-message/tabs",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "userId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户编号。"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号。"
                    },
                    {
                        "name": "superAdmin",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "是否为超级管理员。"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "messageTabOutput"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findTabs",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "统计未读消息",
                "path": "/system/user-message/unread-count",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "userId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户编号。"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号。"
                    },
                    {
                        "name": "types",
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "string"
                            }
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "消息类型集合。"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int64"
                    },
                    "required": true
                },
                "operationCode": "countUnread",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "标记单条消息已读",
                "path": "/system/user-message/read",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "编号。"
                    },
                    {
                        "name": "userId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户编号。"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号。"
                    },
                    {
                        "name": "types",
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "string"
                            }
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "消息类型集合。"
                    },
                    {
                        "name": "actorUserId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "操作用户编号。"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int32"
                    },
                    "required": true
                },
                "operationCode": "markRead",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "标记全部消息已读",
                "path": "/system/user-message/read-all",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "userId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户编号。"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号。"
                    },
                    {
                        "name": "types",
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "string"
                            }
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "消息类型集合。"
                    },
                    {
                        "name": "actorUserId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "操作用户编号。"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int32"
                    },
                    "required": true
                },
                "operationCode": "markAllRead",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "按编号标记消息已读",
                "path": "/system/user-message/update-read",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "ids",
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "integer",
                                "format": "int64"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "编号集合。"
                    },
                    {
                        "name": "userId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户编号。"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号。"
                    },
                    {
                        "name": "actorUserId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "操作用户编号。"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "markIdsRead",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "发送模板通知",
                "path": "/system/notify-template/send-notify",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "actorUserId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "操作用户编号。"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号。"
                    }
                ],
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "notifyTemplateSendInput"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int64"
                    },
                    "required": true
                },
                "operationCode": "sendNotify",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-20T21:37:00",
        "description": "查询、读取并发送用户站内消息。",
        "update_time": "2026-08-25T12:06:00",
        "contract_code": "messageApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);

