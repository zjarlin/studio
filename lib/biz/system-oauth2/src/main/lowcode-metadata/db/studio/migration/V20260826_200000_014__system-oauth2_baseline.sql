INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700013,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:13:00",
        "display_name": "OAuth2",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700013,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "menuPathPrefixes": [
                    "/system/oauth2",
                    "/system/social"
                ],
                "dictionaryTypePrefixes": [
                    "system_oauth2_",
                    "system_social_"
                ]
            },
            "description": "OAuth2 客户端和令牌。",
            "scanPackage": "site.addzero.biz.system.oauth2",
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
        "id": -202608221200004,
        "name": "OAuth2 认证",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700013,
        "create_time": "2026-08-22T12:00:00",
        "description": "OAuth2 客户端和访问令牌。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "oauth2"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -202608210020003,
        "name": "OAuth2 刷新令牌",
        "remark": "实体源码由版本化低代码元数据生成，不暴露通用 CRUD。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "OAuth2RefreshToken",
        "feature_id": -202608221200004,
        "model_code": "oauth2RefreshToken",
        "model_type": "ENTITY",
        "table_name": "system_oauth2_refresh_token",
        "create_time": "2026-08-21T00:20:00",
        "update_time": "2026-08-21T00:20:00",
        "route_config": {
            "path": "/system/oauth2-RefreshToken",
            "className": "OAuth2RefreshToken",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "OAuth2 刷新令牌。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608210020002,
        "name": "OAuth2 授权码",
        "remark": "实体源码由版本化低代码元数据生成，不暴露通用 CRUD。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "OAuth2Code",
        "feature_id": -202608221200004,
        "model_code": "oauth2Code",
        "model_type": "ENTITY",
        "table_name": "system_oauth2_code",
        "create_time": "2026-08-21T00:20:00",
        "update_time": "2026-08-21T00:20:00",
        "route_config": {
            "path": "/system/oauth2-Code",
            "className": "OAuth2Code",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "OAuth2 一次性授权码。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -202608210020001,
        "name": "OAuth2 授权批准记录",
        "remark": "实体源码由版本化低代码元数据生成，不暴露通用 CRUD。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "OAuth2Approve",
        "feature_id": -202608221200004,
        "model_code": "oauth2Approve",
        "model_type": "ENTITY",
        "table_name": "system_oauth2_approve",
        "create_time": "2026-08-21T00:20:00",
        "update_time": "2026-08-21T00:20:00",
        "route_config": {
            "path": "/system/oauth2-Approve",
            "className": "OAuth2Approve",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "OAuth2 用户对客户端授权范围的批准记录。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "sourceMode": "GENERATED"
        }
    },
    {
        "id": -5038,
        "name": "OAuth2 客户端",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "OAuth2Client",
        "feature_id": -202608221200004,
        "model_code": "oauth2Client",
        "model_type": "ENTITY",
        "table_name": "system_oauth2_client",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-14T16:10:00",
        "route_config": {
            "path": "/system/oauth2-client",
            "tree": null,
            "excel": null,
            "className": "OAuth2Client",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "accessTokenValiditySeconds",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "访问令牌有效期，单位秒。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "additionalInformation",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "附加信息 JSON。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "authorities",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "客户端权限标识。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "authorizedGrantTypes",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "允许的授权类型。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "autoApproveScopes",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "自动批准的授权范围。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "clientId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "客户端编号。",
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
                    "name": "description",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "应用描述。",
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
                    "name": "logo",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "应用图标。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "应用名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "redirectUris",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "允许的回调地址。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "refreshTokenValiditySeconds",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "刷新令牌有效期，单位秒。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "resourceIds",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "客户端可访问的资源编号。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "scopes",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "允许的授权范围。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "secret",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "客户端密钥。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "客户端状态。",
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
            "description": "OAuth2 客户端。",
            "queryFields": [
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "访问令牌有效期，单位秒。",
                    "propertyName": "accessTokenValiditySeconds",
                    "parameterName": "accessTokenValiditySeconds",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "附加信息 JSON。",
                    "propertyName": "additionalInformation",
                    "parameterName": "additionalInformation",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "客户端编号。",
                    "propertyName": "clientId",
                    "parameterName": "clientId",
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
                    "description": "应用描述。",
                    "propertyName": "description",
                    "parameterName": "description",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "应用图标。",
                    "propertyName": "logo",
                    "parameterName": "logo",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "应用名称。",
                    "propertyName": "name",
                    "parameterName": "name",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "刷新令牌有效期，单位秒。",
                    "propertyName": "refreshTokenValiditySeconds",
                    "parameterName": "refreshTokenValiditySeconds",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "客户端密钥。",
                    "propertyName": "secret",
                    "parameterName": "secret",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "客户端状态。",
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
        "id": -5037,
        "name": "OAuth2 访问令牌",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "OAuth2AccessToken",
        "feature_id": -202608221200004,
        "model_code": "oauth2AccessToken",
        "model_type": "ENTITY",
        "table_name": "system_oauth2_access_token",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-14T16:10:00",
        "route_config": {
            "path": "/system/oauth2-token",
            "tree": null,
            "excel": null,
            "className": "OAuth2AccessToken",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "accessToken",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "访问令牌值。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "clientId",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "客户端编号。",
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
                    "name": "expiresTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "description": "过期时间。",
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
                    "name": "refreshToken",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "刷新令牌值。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "scopes",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "授权范围。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "租户编号。",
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
                    "name": "userId",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "description": "用户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userInfo",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "用户冗余信息。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userType",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "用户类型。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "OAuth2 访问令牌。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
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
        "id": -202608210021001,
        "label": "租户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020003,
        "order_no": 1,
        "required": false,
        "db_column": "tenant_id",
        "dict_code": null,
        "field_code": "tenantId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021002,
        "label": "用户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020003,
        "order_no": 2,
        "required": true,
        "db_column": "user_id",
        "dict_code": null,
        "field_code": "userId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021003,
        "label": "刷新令牌",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020003,
        "order_no": 3,
        "required": true,
        "db_column": "refresh_token",
        "dict_code": null,
        "field_code": "refreshToken",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": true,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021004,
        "label": "用户类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020003,
        "order_no": 4,
        "required": true,
        "db_column": "user_type",
        "dict_code": null,
        "field_code": "userType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021005,
        "label": "客户端编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020003,
        "order_no": 5,
        "required": true,
        "db_column": "client_id",
        "dict_code": null,
        "field_code": "clientId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021006,
        "label": "授权范围",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020003,
        "order_no": 6,
        "required": false,
        "db_column": "scopes",
        "dict_code": null,
        "field_code": "scopes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021007,
        "label": "过期时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020003,
        "order_no": 7,
        "required": true,
        "db_column": "expires_time",
        "dict_code": null,
        "field_code": "expiresTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021008,
        "label": "租户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 1,
        "required": false,
        "db_column": "tenant_id",
        "dict_code": null,
        "field_code": "tenantId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021009,
        "label": "用户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 2,
        "required": true,
        "db_column": "user_id",
        "dict_code": null,
        "field_code": "userId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021010,
        "label": "用户类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 3,
        "required": true,
        "db_column": "user_type",
        "dict_code": null,
        "field_code": "userType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021011,
        "label": "授权码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 4,
        "required": true,
        "db_column": "code",
        "dict_code": null,
        "field_code": "code",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": true,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021012,
        "label": "客户端编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 5,
        "required": true,
        "db_column": "client_id",
        "dict_code": null,
        "field_code": "clientId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021013,
        "label": "授权范围",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 6,
        "required": false,
        "db_column": "scopes",
        "dict_code": null,
        "field_code": "scopes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021014,
        "label": "过期时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 7,
        "required": true,
        "db_column": "expires_time",
        "dict_code": null,
        "field_code": "expiresTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021015,
        "label": "重定向地址",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 8,
        "required": false,
        "db_column": "redirect_uri",
        "dict_code": null,
        "field_code": "redirectUri",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021016,
        "label": "状态值",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020002,
        "order_no": 9,
        "required": false,
        "db_column": "state",
        "dict_code": null,
        "field_code": "state",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021017,
        "label": "租户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020001,
        "order_no": 1,
        "required": false,
        "db_column": "tenant_id",
        "dict_code": null,
        "field_code": "tenantId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021018,
        "label": "用户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020001,
        "order_no": 2,
        "required": true,
        "db_column": "user_id",
        "dict_code": null,
        "field_code": "userId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021019,
        "label": "用户类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020001,
        "order_no": 3,
        "required": true,
        "db_column": "user_type",
        "dict_code": null,
        "field_code": "userType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021020,
        "label": "客户端编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020001,
        "order_no": 4,
        "required": true,
        "db_column": "client_id",
        "dict_code": null,
        "field_code": "clientId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021021,
        "label": "授权范围",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020001,
        "order_no": 5,
        "required": true,
        "db_column": "scope",
        "dict_code": null,
        "field_code": "scope",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021022,
        "label": "是否批准",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020001,
        "order_no": 6,
        "required": true,
        "db_column": "approved",
        "dict_code": null,
        "field_code": "approved",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210021023,
        "label": "过期时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210020001,
        "order_no": 7,
        "required": true,
        "db_column": "expires_time",
        "dict_code": null,
        "field_code": "expiresTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:20:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-21T00:20:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700103,
        "label": "访问令牌有效期，单位秒",
        "remark": "访问令牌有效期，单位秒。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 1,
        "required": true,
        "db_column": "access_token_validity_seconds",
        "dict_code": null,
        "field_code": "accessTokenValiditySeconds",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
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
        "id": -700104,
        "label": "附加信息 JSON",
        "remark": "附加信息 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 2,
        "required": false,
        "db_column": "additional_information",
        "dict_code": null,
        "field_code": "additionalInformation",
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
        "id": -2026081400104,
        "label": "客户端权限标识。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 3,
        "required": false,
        "db_column": "authorities",
        "dict_code": null,
        "field_code": "authorities",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700105,
        "label": "客户端编号",
        "remark": "客户端编号。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 3,
        "required": true,
        "db_column": "client_id",
        "dict_code": null,
        "field_code": "clientId",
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
        "id": -2026081400105,
        "label": "允许的授权类型。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 4,
        "required": false,
        "db_column": "authorized_grant_types",
        "dict_code": null,
        "field_code": "authorizedGrantTypes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700106,
        "label": "应用描述",
        "remark": "应用描述。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 4,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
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
        "id": -2026081400106,
        "label": "自动批准的授权范围。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 5,
        "required": false,
        "db_column": "auto_approve_scopes",
        "dict_code": null,
        "field_code": "autoApproveScopes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700107,
        "label": "应用图标",
        "remark": "应用图标。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 5,
        "required": true,
        "db_column": "logo",
        "dict_code": null,
        "field_code": "logo",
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
        "id": -700108,
        "label": "应用名称",
        "remark": "应用名称。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 6,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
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
        "id": -700109,
        "label": "刷新令牌有效期，单位秒",
        "remark": "刷新令牌有效期，单位秒。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 7,
        "required": true,
        "db_column": "refresh_token_validity_seconds",
        "dict_code": null,
        "field_code": "refreshTokenValiditySeconds",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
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
        "id": -700110,
        "label": "客户端密钥",
        "remark": "客户端密钥。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 8,
        "required": false,
        "db_column": "secret",
        "dict_code": null,
        "field_code": "secret",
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
        "id": -700111,
        "label": "客户端状态",
        "remark": "客户端状态。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 9,
        "required": true,
        "db_column": "status",
        "dict_code": "common_status",
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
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
        "id": -2026081400111,
        "label": "允许的回调地址。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 13,
        "required": false,
        "db_column": "redirect_uris",
        "dict_code": null,
        "field_code": "redirectUris",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400113,
        "label": "客户端可访问的资源编号。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 15,
        "required": false,
        "db_column": "resource_ids",
        "dict_code": null,
        "field_code": "resourceIds",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400114,
        "label": "允许的授权范围。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 16,
        "required": false,
        "db_column": "scopes",
        "dict_code": null,
        "field_code": "scopes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700112,
        "label": "访问令牌值",
        "remark": "访问令牌值。",
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 1,
        "required": true,
        "db_column": "access_token",
        "dict_code": null,
        "field_code": "accessToken",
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
        "id": -700113,
        "label": "客户端编号",
        "remark": "客户端编号。",
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 2,
        "required": true,
        "db_column": "client_id",
        "dict_code": null,
        "field_code": "clientId",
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
        "id": -700114,
        "label": "过期时间",
        "remark": "过期时间。",
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 3,
        "required": true,
        "db_column": "expires_time",
        "dict_code": null,
        "field_code": "expiresTime",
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
        "id": -700115,
        "label": "刷新令牌值",
        "remark": "刷新令牌值。",
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 4,
        "required": true,
        "db_column": "refresh_token",
        "dict_code": null,
        "field_code": "refreshToken",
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
        "id": -700116,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5037,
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
        "id": -700117,
        "label": "用户编号",
        "remark": "用户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 6,
        "required": true,
        "db_column": "user_id",
        "dict_code": null,
        "field_code": "userId",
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
        "id": -700118,
        "label": "用户类型",
        "remark": "用户类型。",
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 7,
        "required": true,
        "db_column": "user_type",
        "dict_code": null,
        "field_code": "userType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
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
        "id": -2026081400121,
        "label": "授权范围。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 8,
        "required": false,
        "db_column": "scopes",
        "dict_code": null,
        "field_code": "scopes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081414601,
        "label": "用户信息",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5037,
        "order_no": 90,
        "required": false,
        "db_column": "user_info",
        "dict_code": null,
        "field_code": "userInfo",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T14:59:00",
        "kotlin_type": "Map<String, String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:07:00",
        "enum_storage": null,
        "form_control": "textarea",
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
        "id": -800099,
        "label": "访问令牌有效期，单位秒。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 1,
        "query_code": "accessTokenValiditySeconds",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800100,
        "label": "附加信息 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 2,
        "query_code": "additionalInformation",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800101,
        "label": "客户端编号。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 3,
        "query_code": "clientId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800102,
        "label": "应用描述。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 4,
        "query_code": "description",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800103,
        "label": "应用图标。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 5,
        "query_code": "logo",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800104,
        "label": "应用名称。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 6,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800105,
        "label": "刷新令牌有效期，单位秒。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 7,
        "query_code": "refreshTokenValiditySeconds",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800106,
        "label": "客户端密钥。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 8,
        "query_code": "secret",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800107,
        "label": "客户端状态。",
        "creator": null,
        "updater": null,
        "model_id": -5038,
        "order_no": 9,
        "query_code": "status",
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
        "id": -900099,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800107,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900100,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800106,
        "field_code": "secret",
        "param_name": "secret",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900101,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800105,
        "field_code": "refreshTokenValiditySeconds",
        "param_name": "refreshTokenValiditySeconds",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900102,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800104,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900103,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800103,
        "field_code": "logo",
        "param_name": "logo",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900104,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800102,
        "field_code": "description",
        "param_name": "description",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900105,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800101,
        "field_code": "clientId",
        "param_name": "clientId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900106,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800100,
        "field_code": "additionalInformation",
        "param_name": "additionalInformation",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900107,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800099,
        "field_code": "accessTokenValiditySeconds",
        "param_name": "accessTokenValiditySeconds",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_group
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_group, $code_studio_baseline$
[
    {
        "id": -202608201226001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200004,
        "group_code": "oauth2Constants",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 授权功能使用的协议与业务常量。",
        "object_name": "OAuth2Constants",
        "update_time": "2026-08-20T12:26:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201227001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "授权码响应类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "RESPONSE_TYPE_CODE",
        "constant_value": "code",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "访问令牌响应类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "RESPONSE_TYPE_TOKEN",
        "constant_value": "token",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "授权码许可类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "GRANT_AUTHORIZATION_CODE",
        "constant_value": "authorization_code",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "密码许可类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "GRANT_PASSWORD",
        "constant_value": "password",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227005,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "客户端凭证许可类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "GRANT_CLIENT_CREDENTIALS",
        "constant_value": "client_credentials",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227006,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 60,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "刷新令牌许可类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "GRANT_REFRESH_TOKEN",
        "constant_value": "refresh_token",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227007,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 70,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "隐式许可类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "GRANT_IMPLICIT",
        "constant_value": "implicit",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227008,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 80,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "Bearer 访问令牌类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "TOKEN_TYPE_BEARER",
        "constant_value": "bearer",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227009,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 90,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 管理员用户类型。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "ADMIN_USER_TYPE",
        "constant_value": "2",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227010,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 100,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "已启用的 OAuth2 用户状态。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "ENABLED_USER_STATUS",
        "constant_value": "1",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227011,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 110,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "已禁用的 OAuth2 客户端状态。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "DISABLED_CLIENT_STATUS",
        "constant_value": "0",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227012,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 120,
        "value_type": "LONG",
        "create_time": "2026-08-20T12:26:00",
        "description": "授权码有效秒数。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "AUTHORIZATION_CODE_TIMEOUT_SECONDS",
        "constant_value": "300",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227013,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 130,
        "value_type": "LONG",
        "create_time": "2026-08-20T12:26:00",
        "description": "用户授权批准有效秒数。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "APPROVAL_TIMEOUT_SECONDS",
        "constant_value": "2592000",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227014,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 140,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "用户信息中的昵称字段名。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "USER_INFO_NICKNAME",
        "constant_value": "nickname",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227015,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 150,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "用户信息中的部门编号字段名。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "USER_INFO_DEPARTMENT_ID",
        "constant_value": "deptId",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227016,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 160,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "登录凭据错误时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "AUTH_LOGIN_BAD_CREDENTIALS",
        "constant_value": "1002000000",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227017,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 170,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "登录用户被禁用时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "AUTH_LOGIN_USER_DISABLED",
        "constant_value": "1002000001",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227018,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 180,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 客户端不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_CLIENT_NOT_EXISTS",
        "constant_value": "1002020000",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227019,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 190,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 客户端被禁用时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_CLIENT_DISABLED",
        "constant_value": "1002020002",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227020,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 200,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 许可类型不支持时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_GRANT_TYPE_UNSUPPORTED",
        "constant_value": "1002020003",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227021,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 210,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 授权范围越界时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_SCOPE_EXCEEDED",
        "constant_value": "1002020004",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227022,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 220,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 回调地址无效时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_REDIRECT_URI_INVALID",
        "constant_value": "1002020005",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227023,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 230,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 客户端密钥无效时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_CLIENT_SECRET_INVALID",
        "constant_value": "1002020006",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227024,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 240,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 授权客户端不匹配时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_GRANT_CLIENT_ID_MISMATCH",
        "constant_value": "1002021000",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227025,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 250,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 授权回调地址不匹配时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_GRANT_REDIRECT_URI_MISMATCH",
        "constant_value": "1002021001",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227026,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 260,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 授权状态不匹配时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_GRANT_STATE_MISMATCH",
        "constant_value": "1002021002",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227027,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 270,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 授权码不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_CODE_NOT_EXISTS",
        "constant_value": "1002022000",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227028,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 280,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 授权码过期时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_CODE_EXPIRED",
        "constant_value": "1002022001",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227029,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 290,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 Bearer 认证提供端编码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_BEARER_AUTH_PROVIDER",
        "constant_value": "oauth2-bearer",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227030,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 300,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "读取用户信息的 OAuth2 授权范围。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_SCOPE_USER_READ",
        "constant_value": "user.read",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227031,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 310,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:26:00",
        "description": "修改用户信息的 OAuth2 授权范围。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "OAUTH2_SCOPE_USER_WRITE",
        "constant_value": "user.write",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227032,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 320,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 用户手机号长度。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "MOBILE_LENGTH",
        "constant_value": "11",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227033,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 330,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "OAuth2 用户邮箱最大字符数。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "MAX_EMAIL_LENGTH",
        "constant_value": "50",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227034,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 340,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "用户手机号已存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "USER_MOBILE_EXISTS",
        "constant_value": "1002003001",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227035,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 350,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "用户邮箱已存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "USER_EMAIL_EXISTS",
        "constant_value": "1002003002",
        "constant_group_id": -202608201226001
    },
    {
        "id": -202608201227036,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 360,
        "value_type": "INT",
        "create_time": "2026-08-20T12:26:00",
        "description": "用户不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:26:00",
        "constant_name": "USER_NOT_EXISTS",
        "constant_value": "1002003003",
        "constant_group_id": -202608201226001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608210022013,
        "kind": "STRUCTURE",
        "name": "OAuth2 令牌分页请求",
        "fields": [
            {
                "name": "pageNo",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "sourcePath": "pageNo",
                "description": "页码",
                "nullability": "NON_NULL"
            },
            {
                "name": "pageSize",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "sourcePath": "pageSize",
                "description": "每页数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2TokenPageRequest",
        "class_name": "OAuth2TokenPageRequest",
        "feature_id": -202608221200004,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "校验后的 OAuth2 令牌分页参数。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022012,
        "kind": "STRUCTURE",
        "name": "OAuth2 请求参数",
        "fields": [
            {
                "name": "query",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "io.ktor.http.Parameters"
                },
                "sourcePath": "query",
                "description": "查询条件",
                "nullability": "NON_NULL"
            },
            {
                "name": "form",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "io.ktor.http.Parameters"
                },
                "sourcePath": "form",
                "description": "表单",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2RequestParameters",
        "class_name": "OAuth2RequestParameters",
        "feature_id": -202608221200004,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "合并查询参数和表单参数的内部结构。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022011,
        "kind": "STRUCTURE",
        "name": "OAuth2 令牌快照",
        "fields": [
            {
                "name": "accessToken",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "accessToken",
                "description": "访问令牌",
                "nullability": "NON_NULL"
            },
            {
                "name": "refreshToken",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "refreshToken",
                "description": "刷新令牌",
                "nullability": "NON_NULL"
            },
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
                "name": "userType",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "sourcePath": "userType",
                "description": "用户类型",
                "nullability": "NON_NULL"
            },
            {
                "name": "clientId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "clientId",
                "description": "客户端编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "scopes",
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
                    "qualifiedName": "kotlin.collections.List"
                },
                "sourcePath": "scopes",
                "description": "作用域集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "expiresTime",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "java.time.LocalDateTime"
                },
                "sourcePath": "expiresTime",
                "description": "过期时间",
                "nullability": "NON_NULL"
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
        "dto_code": "oauth2TokenSnapshot",
        "class_name": "OAuth2TokenSnapshot",
        "feature_id": -202608221200004,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "授权服务内部使用的令牌快照。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022010,
        "kind": "INPUT",
        "name": "OAuth2 用户更新输入",
        "fields": [
            {
                "name": "nickname",
                "schema": {
                    "type": "string",
                    "description": "用户昵称。"
                },
                "sourcePath": "nickname",
                "description": "用户昵称。",
                "nullability": "NULLABLE"
            },
            {
                "name": "email",
                "schema": {
                    "type": "string",
                    "description": "用户邮箱。"
                },
                "sourcePath": "email",
                "description": "用户邮箱。",
                "nullability": "NULLABLE"
            },
            {
                "name": "mobile",
                "schema": {
                    "type": "string",
                    "description": "手机号码。"
                },
                "sourcePath": "mobile",
                "description": "手机号码。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sex",
                "schema": {
                    "type": "string",
                    "description": "用户性别。"
                },
                "sourcePath": "sex",
                "description": "用户性别。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2UserUpdateInput",
        "class_name": "OAuth2UserUpdateCommand",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 用户信息更新请求。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022009,
        "kind": "STRUCTURE",
        "name": "OAuth2 Bearer 主体",
        "fields": [
            {
                "name": "login",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.platform.core.LoginPrincipal"
                },
                "sourcePath": "login",
                "description": "登录信息",
                "nullability": "NON_NULL"
            },
            {
                "name": "scopes",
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
                "sourcePath": "scopes",
                "description": "作用域集合",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2BearerPrincipal",
        "class_name": "OAuth2BearerPrincipal",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 Bearer 认证后得到的主体。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022008,
        "kind": "INPUT",
        "name": "OAuth2 授权确认输入",
        "fields": [
            {
                "name": "responseType",
                "schema": {
                    "type": "string",
                    "description": "响应类型。"
                },
                "sourcePath": "responseType",
                "description": "响应类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "clientId",
                "schema": {
                    "type": "string",
                    "description": "客户端编号。"
                },
                "sourcePath": "clientId",
                "description": "客户端编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "scope",
                "schema": {
                    "type": "string",
                    "description": "授权范围确认 JSON。"
                },
                "sourcePath": "scope",
                "description": "授权范围确认 JSON。",
                "nullability": "NULLABLE"
            },
            {
                "name": "redirectUri",
                "schema": {
                    "type": "string",
                    "description": "重定向地址。"
                },
                "sourcePath": "redirectUri",
                "description": "重定向地址。",
                "nullability": "NON_NULL"
            },
            {
                "name": "autoApprove",
                "schema": {
                    "type": "boolean",
                    "description": "是否使用历史批准记录自动授权。"
                },
                "sourcePath": "autoApprove",
                "description": "是否使用历史批准记录自动授权。",
                "nullability": "NON_NULL"
            },
            {
                "name": "state",
                "schema": {
                    "type": "string",
                    "description": "状态值。"
                },
                "sourcePath": "state",
                "description": "状态值。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2AuthorizationInput",
        "class_name": "OAuth2AuthorizationRequest",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 授权确认请求。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022007,
        "kind": "OUTPUT",
        "name": "OAuth2 授权页输出",
        "fields": [
            {
                "name": "client",
                "schema": {
                    "typeRef": {
                        "dtoCode": "oauth2AuthorizationClientOutput"
                    },
                    "description": "客户端信息。"
                },
                "sourcePath": "client",
                "description": "客户端信息。",
                "nullability": "NON_NULL"
            },
            {
                "name": "scopes",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "oauth2ScopeApprovalOutput"
                        }
                    },
                    "description": "授权范围及确认状态。"
                },
                "sourcePath": "scopes",
                "description": "授权范围及确认状态。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2AuthorizationInfoOutput",
        "class_name": "OAuth2AuthorizationInfo",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 授权页信息。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022006,
        "kind": "OUTPUT",
        "name": "OAuth2 授权范围确认输出",
        "fields": [
            {
                "name": "key",
                "schema": {
                    "type": "string",
                    "description": "授权范围标识。"
                },
                "sourcePath": "key",
                "description": "授权范围标识。",
                "nullability": "NON_NULL"
            },
            {
                "name": "value",
                "schema": {
                    "type": "boolean",
                    "description": "是否已批准。"
                },
                "sourcePath": "value",
                "description": "是否已批准。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2ScopeApprovalOutput",
        "class_name": "OAuth2ScopeApproval",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 授权范围确认状态。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022005,
        "kind": "OUTPUT",
        "name": "OAuth2 授权页客户端输出",
        "fields": [
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "应用名称。"
                },
                "sourcePath": "name",
                "description": "应用名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "logo",
                "schema": {
                    "type": "string",
                    "description": "应用图标。"
                },
                "sourcePath": "logo",
                "description": "应用图标。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2AuthorizationClientOutput",
        "class_name": "OAuth2AuthorizationClient",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 授权页客户端信息。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022004,
        "kind": "OUTPUT",
        "name": "OAuth2 令牌校验输出",
        "fields": [
            {
                "name": "userId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "用户编号。"
                },
                "sourcePath": "userId",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "user_id"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "用户编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "userType",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "用户类型。"
                },
                "sourcePath": "userType",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "user_type"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "用户类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "tenantId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "租户编号。"
                },
                "sourcePath": "tenantId",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "tenant_id"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "租户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "clientId",
                "schema": {
                    "type": "string",
                    "description": "客户端编号。"
                },
                "sourcePath": "clientId",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "client_id"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "客户端编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "scopes",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "string"
                    },
                    "description": "授权范围。"
                },
                "sourcePath": "scopes",
                "description": "授权范围。",
                "nullability": "NON_NULL"
            },
            {
                "name": "accessToken",
                "schema": {
                    "type": "string",
                    "description": "访问令牌。"
                },
                "sourcePath": "accessToken",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "access_token"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "访问令牌。",
                "nullability": "NON_NULL"
            },
            {
                "name": "exp",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "过期时间戳，单位秒。"
                },
                "sourcePath": "exp",
                "description": "过期时间戳，单位秒。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2TokenIntrospectionOutput",
        "class_name": "OAuth2TokenIntrospectionResponse",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 令牌校验响应。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022003,
        "kind": "OUTPUT",
        "name": "OAuth2 访问令牌输出",
        "fields": [
            {
                "name": "accessToken",
                "schema": {
                    "type": "string",
                    "description": "访问令牌。"
                },
                "sourcePath": "accessToken",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "access_token"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "访问令牌。",
                "nullability": "NON_NULL"
            },
            {
                "name": "refreshToken",
                "schema": {
                    "type": "string",
                    "description": "刷新令牌。"
                },
                "sourcePath": "refreshToken",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "refresh_token"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "刷新令牌。",
                "nullability": "NON_NULL"
            },
            {
                "name": "tokenType",
                "schema": {
                    "type": "string",
                    "description": "令牌类型。"
                },
                "sourcePath": "tokenType",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "token_type"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "令牌类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "expiresIn",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "剩余有效秒数。"
                },
                "sourcePath": "expiresIn",
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "expires_in"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "剩余有效秒数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "scope",
                "schema": {
                    "type": "string",
                    "description": "以空格分隔的授权范围。"
                },
                "sourcePath": "scope",
                "description": "以空格分隔的授权范围。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2AccessTokenOutput",
        "class_name": "OAuth2AccessTokenResponse",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 访问令牌响应。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022002,
        "kind": "INPUT",
        "name": "OAuth2 令牌交换输入",
        "fields": [
            {
                "name": "grantType",
                "schema": {
                    "type": "string",
                    "description": "授权类型。"
                },
                "sourcePath": "grantType",
                "description": "授权类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "code",
                "schema": {
                    "type": "string",
                    "description": "授权码。"
                },
                "sourcePath": "code",
                "description": "授权码。",
                "nullability": "NULLABLE"
            },
            {
                "name": "redirectUri",
                "schema": {
                    "type": "string",
                    "description": "重定向地址。"
                },
                "sourcePath": "redirectUri",
                "description": "重定向地址。",
                "nullability": "NULLABLE"
            },
            {
                "name": "state",
                "schema": {
                    "type": "string",
                    "description": "状态值。"
                },
                "sourcePath": "state",
                "description": "状态值。",
                "nullability": "NULLABLE"
            },
            {
                "name": "username",
                "schema": {
                    "type": "string",
                    "description": "用户账号。"
                },
                "sourcePath": "username",
                "description": "用户账号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "password",
                "schema": {
                    "type": "string",
                    "description": "用户密码。"
                },
                "sourcePath": "password",
                "description": "用户密码。",
                "nullability": "NULLABLE"
            },
            {
                "name": "scope",
                "schema": {
                    "type": "string",
                    "description": "以空格分隔的授权范围。"
                },
                "sourcePath": "scope",
                "description": "以空格分隔的授权范围。",
                "nullability": "NULLABLE"
            },
            {
                "name": "refreshToken",
                "schema": {
                    "type": "string",
                    "description": "刷新令牌。"
                },
                "sourcePath": "refreshToken",
                "description": "刷新令牌。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2TokenExchangeInput",
        "class_name": "OAuth2TokenExchangeRequest",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 令牌交换请求。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210022001,
        "kind": "INPUT",
        "name": "OAuth2 客户端身份",
        "fields": [
            {
                "name": "clientId",
                "schema": {
                    "type": "string",
                    "description": "客户端编号。"
                },
                "sourcePath": "clientId",
                "description": "客户端编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "clientSecret",
                "schema": {
                    "type": "string",
                    "description": "客户端密钥。"
                },
                "sourcePath": "clientSecret",
                "description": "客户端密钥。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "oauth2ClientCredentials",
        "class_name": "OAuth2ClientCredentials",
        "feature_id": -202608221200004,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 客户端身份。",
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
        "id": -202608210023004,
        "name": "OAuth2 Bearer 认证器",
        "path": "/system/oauth2/bearer",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "OAuth2BearerAuthenticator",
        "feature_id": -202608221200004,
        "operations": [
            {
                "name": "解析 Bearer 主体",
                "path": "/system/oauth2/bearer/authenticate",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "token",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "令牌"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "oauth2BearerPrincipal"
                        }
                    },
                    "required": false
                },
                "operationCode": "authenticate",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "使用 opaque access token 解析 OAuth2 主体。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "oauth2BearerAuthenticator",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210023003,
        "name": "OAuth2 管理端令牌服务",
        "path": "/system/oauth2-token",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "OAuth2TokenAdminService",
        "feature_id": -202608221200004,
        "operations": [
            {
                "name": "分页查询访问令牌",
                "path": "/system/oauth2-token/page",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "pageNo",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "页码"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "每页数量"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.system.oauth2.generated.entity.OAuth2AccessToken"
                                }
                            ],
                            "qualifiedName": "site.addzero.platform.core.PageResult"
                        }
                    },
                    "required": true
                },
                "operationCode": "findPage",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "撤销访问令牌",
                "path": "/system/oauth2-token/delete",
                "method": "DELETE",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "accessToken",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "访问令牌"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "revoke",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "批量撤销访问令牌",
                "path": "/system/oauth2-token/delete-list",
                "method": "DELETE",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "accessTokens",
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "string"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "访问令牌集合"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "revokeAll",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "分页查询和撤销 OAuth2 访问令牌。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "oauth2TokenAdmin",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210023002,
        "name": "OAuth2 用户资料服务",
        "path": "/system/oauth2/user",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "OAuth2UserService",
        "feature_id": -202608221200004,
        "operations": [
            {
                "name": "查询用户资料",
                "path": "/system/oauth2/user/get",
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
                        "description": "用户编号"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.user.generated.entity.SystemUser"
                        }
                    },
                    "required": true
                },
                "operationCode": "findUser",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新用户资料",
                "path": "/system/oauth2/user/update",
                "method": "PUT",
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
                        "description": "用户编号"
                    },
                    {
                        "name": "tenantId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "租户编号"
                    }
                ],
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "oauth2UserUpdateInput"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "updateUser",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "查询和修改 OAuth2 授权用户资料。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "oauth2User",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210023001,
        "name": "OAuth2 对外授权服务",
        "path": "/system/oauth2",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "OAuth2AuthorizationService",
        "feature_id": -202608221200004,
        "operations": [
            {
                "name": "交换访问令牌",
                "path": "/system/oauth2/token",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "credentials",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "oauth2ClientCredentials"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "凭据"
                    }
                ],
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "oauth2TokenExchangeInput"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "oauth2AccessTokenOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "exchangeToken",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "撤销访问令牌",
                "path": "/system/oauth2/token/revoke",
                "method": "DELETE",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "credentials",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "oauth2ClientCredentials"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "凭据"
                    },
                    {
                        "name": "token",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "令牌"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "revokeToken",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "校验访问令牌",
                "path": "/system/oauth2/check-token",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "credentials",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "oauth2ClientCredentials"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "凭据"
                    },
                    {
                        "name": "token",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "令牌"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "oauth2TokenIntrospectionOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "checkToken",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询授权页信息",
                "path": "/system/oauth2/authorize/info",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "principal",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.platform.core.LoginPrincipal"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "认证主体"
                    },
                    {
                        "name": "clientId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "客户端编号"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "oauth2AuthorizationInfoOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "findAuthorizationInfo",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "确认 OAuth2 授权",
                "path": "/system/oauth2/authorize",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "principal",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.platform.core.LoginPrincipal"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "认证主体"
                    }
                ],
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "oauth2AuthorizationInput"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "type": "string"
                    },
                    "required": false
                },
                "operationCode": "authorize",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:20:00",
        "description": "OAuth2 令牌交换、校验和授权能力。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "oauth2Authorization",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);

