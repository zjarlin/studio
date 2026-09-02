INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700010,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:12:20",
        "display_name": "系统日志",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700010,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "menuPathPrefixes": [
                    "/infra/log",
                    "/system/log"
                ],
                "dictionaryTypePrefixes": [
                    "infra_api_",
                    "infra_operate_",
                    "system_login_"
                ]
            },
            "description": "访问、操作和登录日志。",
            "scanPackage": "site.addzero.biz.system.logger",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero.biz.system",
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
        "id": -202608221200007,
        "name": "系统日志",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700010,
        "create_time": "2026-08-22T12:00:00",
        "description": "访问、错误、登录和操作日志。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "logger"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5030,
        "name": "操作日志",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "OperateLog",
        "feature_id": -202608221200007,
        "model_code": "operateLog",
        "model_type": "ENTITY",
        "table_name": "system_operate_log",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:00",
        "route_config": {
            "path": "/system/operate-log",
            "tree": null,
            "excel": {
                "fileName": "操作日志.xls",
                "sheetName": "操作日志",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userId",
                        "type": "integer",
                        "format": "int64",
                        "required": false,
                        "description": "操作用户编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "type",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "操作模块类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "subType",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "操作名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "bizId",
                        "type": "integer",
                        "format": "int64",
                        "required": true,
                        "description": "操作模块业务编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "action",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "操作内容。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "extra",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "扩展字段。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userId",
                        "type": "integer",
                        "format": "int64",
                        "required": false,
                        "description": "操作用户编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "type",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "操作模块类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "subType",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "操作名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "bizId",
                        "type": "integer",
                        "format": "int64",
                        "required": true,
                        "description": "操作模块业务编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "action",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "操作内容。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "extra",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "扩展字段。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "OperateLog导入模板.xls",
                "templateSheetName": "操作日志"
            },
            "className": "OperateLog",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "action",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "操作内容。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "bizId",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "description": "操作模块业务编号。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "extra",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "扩展字段。",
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
                    "name": "requestMethod",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求方法名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestUrl",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求地址。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "subType",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "操作名。",
                    "arrayItemType": null,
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
                    "name": "traceId",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "链路追踪编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "type",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "操作模块类型。",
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
                    "name": "userAgent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "浏览器 UA。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "操作用户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userIp",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "用户 IP。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "操作日志。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "操作内容。",
                    "propertyName": "action",
                    "parameterName": "action",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "操作模块业务编号。",
                    "propertyName": "bizId",
                    "parameterName": "bizId",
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
                    "description": "扩展字段。",
                    "propertyName": "extra",
                    "parameterName": "extra",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求方法名。",
                    "propertyName": "requestMethod",
                    "parameterName": "requestMethod",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求地址。",
                    "propertyName": "requestUrl",
                    "parameterName": "requestUrl",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "操作名。",
                    "propertyName": "subType",
                    "parameterName": "subType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "链路追踪编号。",
                    "propertyName": "traceId",
                    "parameterName": "traceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "操作模块类型。",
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
                    "description": "浏览器 UA。",
                    "propertyName": "userAgent",
                    "parameterName": "userAgent",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "操作用户编号。",
                    "propertyName": "userId",
                    "parameterName": "userId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "用户 IP。",
                    "propertyName": "userIp",
                    "parameterName": "userIp",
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
            "baseModels": [
                "BASE_ENTITY",
                "DELETED"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5029,
        "name": "登录日志",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "LoginLog",
        "feature_id": -202608221200007,
        "model_code": "loginLog",
        "model_type": "ENTITY",
        "table_name": "system_login_log",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:00",
        "route_config": {
            "path": "/system/login-log",
            "tree": null,
            "excel": {
                "fileName": "登录日志.xls",
                "sheetName": "登录日志",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "logType",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "日志类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "username",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户账号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "result",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "登录结果。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "logType",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "日志类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "username",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户账号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "result",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "登录结果。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "LoginLog导入模板.xls",
                "templateSheetName": "登录日志"
            },
            "className": "LoginLog",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "user.nickname",
                "user.realname",
                "user.userType",
                "user.username",
                "userId"
            ],
            "properties": [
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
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
                    "name": "logType",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "日志类型。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestMethod",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求方法名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestUrl",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求地址。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "result",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "登录结果。",
                    "arrayItemType": null,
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
                    "name": "traceId",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "链路追踪编号。",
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
                    "name": "user",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "登录用户。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userAgent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "浏览器 UA。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "登录用户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userIp",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "用户 IP。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "username",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "用户账号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "登录日志。",
            "queryFields": [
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
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "日志类型。",
                    "propertyName": "logType",
                    "parameterName": "logType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求方法名。",
                    "propertyName": "requestMethod",
                    "parameterName": "requestMethod",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求地址。",
                    "propertyName": "requestUrl",
                    "parameterName": "requestUrl",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "STATE_SWITCH",
                    "required": false,
                    "stateCases": [
                        {
                            "operator": "EQ",
                            "expression": "0",
                            "parameterValue": "true"
                        },
                        {
                            "operator": "GT",
                            "expression": "0",
                            "parameterValue": "false"
                        }
                    ],
                    "description": "登录结果。",
                    "propertyName": "result",
                    "parameterName": "status",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "链路追踪编号。",
                    "propertyName": "traceId",
                    "parameterName": "traceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "浏览器 UA。",
                    "propertyName": "userAgent",
                    "parameterName": "userAgent",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "登录用户编号。",
                    "propertyName": "userId",
                    "parameterName": "userId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "用户 IP。",
                    "propertyName": "userIp",
                    "parameterName": "userIp",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "用户账号。",
                    "propertyName": "username",
                    "parameterName": "username",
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
            "baseModels": [
                "BASE_ENTITY",
                "DELETED"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5028,
        "name": "API 错误日志",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "ApiErrorLog",
        "feature_id": -202608221200007,
        "model_code": "apiErrorLog",
        "model_type": "ENTITY",
        "table_name": "infra_api_error_log",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:00",
        "route_config": {
            "path": "/infra/api-error-log",
            "tree": null,
            "excel": {
                "fileName": "ApiErrorLog.xls",
                "sheetName": "数据",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "applicationName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "应用名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestParams",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "请求参数。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "异常发生时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionMessage",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常消息。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionRootCauseMessage",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常根消息。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionStackTrace",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常栈轨迹。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionClassName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常发生类名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionFileName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常发生文件。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionMethodName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常发生方法。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionLineNumber",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "异常发生行号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processStatus",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "处理状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "处理时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "applicationName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "应用名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestParams",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "请求参数。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "异常发生时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionMessage",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常消息。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionRootCauseMessage",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常根消息。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionStackTrace",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常栈轨迹。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionClassName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常发生类名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionFileName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常发生文件。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionMethodName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "异常发生方法。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "exceptionLineNumber",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "异常发生行号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processStatus",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "处理状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "处理时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "ApiErrorLog导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "ApiErrorLog",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "processUser.nickname",
                "processUser.realname",
                "processUser.userType",
                "processUser.username",
                "processUserId",
                "user.nickname",
                "user.realname",
                "user.userType",
                "user.username",
                "userId"
            ],
            "properties": [
                {
                    "name": "applicationName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "应用名。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionClassName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "异常发生类名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionFileName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "异常发生文件。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionLineNumber",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "异常发生行号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionMessage",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "异常消息。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionMethodName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "异常发生方法。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "异常名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionRootCauseMessage",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "异常根消息。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionStackTrace",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "异常栈轨迹。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "exceptionTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "description": "异常发生时间。",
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
                    "name": "processStatus",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "处理状态。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "处理时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processUser",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "处理用户。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processUserId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "处理用户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestMethod",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求方法名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestParams",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "请求参数。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestUrl",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求地址。",
                    "arrayItemType": null,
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
                    "name": "traceId",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "链路追踪编号。",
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
                    "name": "user",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "异常请求用户。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userAgent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "浏览器 UA。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "异常请求用户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userIp",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "用户 IP。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "API 错误日志。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "应用名。",
                    "propertyName": "applicationName",
                    "parameterName": "applicationName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常发生类名。",
                    "propertyName": "exceptionClassName",
                    "parameterName": "exceptionClassName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常发生文件。",
                    "propertyName": "exceptionFileName",
                    "parameterName": "exceptionFileName",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常发生行号。",
                    "propertyName": "exceptionLineNumber",
                    "parameterName": "exceptionLineNumber",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常消息。",
                    "propertyName": "exceptionMessage",
                    "parameterName": "exceptionMessage",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常发生方法。",
                    "propertyName": "exceptionMethodName",
                    "parameterName": "exceptionMethodName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常名。",
                    "propertyName": "exceptionName",
                    "parameterName": "exceptionName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常根消息。",
                    "propertyName": "exceptionRootCauseMessage",
                    "parameterName": "exceptionRootCauseMessage",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常栈轨迹。",
                    "propertyName": "exceptionStackTrace",
                    "parameterName": "exceptionStackTrace",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常发生时间。",
                    "propertyName": "exceptionTime",
                    "parameterName": "exceptionTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理状态。",
                    "propertyName": "processStatus",
                    "parameterName": "processStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理时间。",
                    "propertyName": "processTime",
                    "parameterName": "processTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理用户编号。",
                    "propertyName": "processUserId",
                    "parameterName": "processUserId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求方法名。",
                    "propertyName": "requestMethod",
                    "parameterName": "requestMethod",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求参数。",
                    "propertyName": "requestParams",
                    "parameterName": "requestParams",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求地址。",
                    "propertyName": "requestUrl",
                    "parameterName": "requestUrl",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "链路追踪编号。",
                    "propertyName": "traceId",
                    "parameterName": "traceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "浏览器 UA。",
                    "propertyName": "userAgent",
                    "parameterName": "userAgent",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "异常请求用户编号。",
                    "propertyName": "userId",
                    "parameterName": "userId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "用户 IP。",
                    "propertyName": "userIp",
                    "parameterName": "userIp",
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
            "baseModels": [
                "BASE_ENTITY",
                "DELETED"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5027,
        "name": "API 访问日志",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "ApiAccessLog",
        "feature_id": -202608221200007,
        "model_code": "apiAccessLog",
        "model_type": "ENTITY",
        "table_name": "infra_api_access_log",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:00",
        "route_config": {
            "path": "/infra/api-access-log",
            "tree": null,
            "excel": {
                "fileName": "ApiAccessLog.xls",
                "sheetName": "数据",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "applicationName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "应用名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestParams",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求参数。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "responseBody",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "响应结果。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "operateModule",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "操作模块。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "operateName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "操作名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "operateType",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "操作分类。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "beginTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "开始请求时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "endTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "结束请求时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "duration",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "执行时长。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "resultCode",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "结果码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "resultMsg",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "结果提示。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "traceId",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "链路追踪编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestMethod",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求方法名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestUrl",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userIp",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户 IP。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "userAgent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "浏览器 UA。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "applicationName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "应用名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "requestParams",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "请求参数。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "responseBody",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "响应结果。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "operateModule",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "操作模块。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "operateName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "操作名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "operateType",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "操作分类。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "beginTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "开始请求时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "endTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "结束请求时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "duration",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "执行时长。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "resultCode",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "结果码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "resultMsg",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "结果提示。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "ApiAccessLog导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "ApiAccessLog",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "user.nickname",
                "user.realname",
                "user.userType",
                "user.username",
                "userId"
            ],
            "properties": [
                {
                    "name": "applicationName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "应用名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "beginTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "description": "开始请求时间。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "duration",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "执行时长。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "endTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "description": "结束请求时间。",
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
                    "name": "operateModule",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "操作模块。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "operateName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "操作名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "operateType",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "操作分类。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestMethod",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求方法名。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestParams",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求参数。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestUrl",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "请求地址。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "responseBody",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "响应结果。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "resultCode",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "结果码。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "resultMsg",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "结果提示。",
                    "arrayItemType": null,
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
                    "name": "traceId",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "链路追踪编号。",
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
                    "name": "user",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "访问用户。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userAgent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "浏览器 UA。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "访问用户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userIp",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "用户 IP。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "API 访问日志。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "应用名。",
                    "propertyName": "applicationName",
                    "parameterName": "applicationName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "开始请求时间。",
                    "propertyName": "beginTime",
                    "parameterName": "beginTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "GE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "执行时长。",
                    "propertyName": "duration",
                    "parameterName": "duration",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "结束请求时间。",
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
                    "description": "操作模块。",
                    "propertyName": "operateModule",
                    "parameterName": "operateModule",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "操作名。",
                    "propertyName": "operateName",
                    "parameterName": "operateName",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "操作分类。",
                    "propertyName": "operateType",
                    "parameterName": "operateType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求方法名。",
                    "propertyName": "requestMethod",
                    "parameterName": "requestMethod",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求参数。",
                    "propertyName": "requestParams",
                    "parameterName": "requestParams",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "请求地址。",
                    "propertyName": "requestUrl",
                    "parameterName": "requestUrl",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "响应结果。",
                    "propertyName": "responseBody",
                    "parameterName": "responseBody",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "结果码。",
                    "propertyName": "resultCode",
                    "parameterName": "resultCode",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "结果提示。",
                    "propertyName": "resultMsg",
                    "parameterName": "resultMsg",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "链路追踪编号。",
                    "propertyName": "traceId",
                    "parameterName": "traceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "浏览器 UA。",
                    "propertyName": "userAgent",
                    "parameterName": "userAgent",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "访问用户编号。",
                    "propertyName": "userId",
                    "parameterName": "userId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "用户 IP。",
                    "propertyName": "userIp",
                    "parameterName": "userIp",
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
            "baseModels": [
                "BASE_ENTITY",
                "DELETED"
            ],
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
        "id": -700168,
        "label": "操作内容",
        "remark": "操作内容。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 1,
        "required": true,
        "db_column": "action",
        "dict_code": null,
        "field_code": "action",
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
        "id": -700169,
        "label": "操作模块业务编号",
        "remark": "操作模块业务编号。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 2,
        "required": true,
        "db_column": "biz_id",
        "dict_code": null,
        "field_code": "bizId",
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
        "id": -700171,
        "label": "扩展字段",
        "remark": "扩展字段。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 4,
        "required": false,
        "db_column": "extra",
        "dict_code": null,
        "field_code": "extra",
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
        "id": -700172,
        "label": "请求方法名",
        "remark": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 5,
        "required": false,
        "db_column": "request_method",
        "dict_code": null,
        "field_code": "requestMethod",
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
        "id": -700173,
        "label": "请求地址",
        "remark": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 6,
        "required": false,
        "db_column": "request_url",
        "dict_code": null,
        "field_code": "requestUrl",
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
        "id": -700174,
        "label": "操作名",
        "remark": "操作名。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 7,
        "required": true,
        "db_column": "sub_type",
        "dict_code": null,
        "field_code": "subType",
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
        "id": -700175,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 8,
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
        "id": -700176,
        "label": "链路追踪编号",
        "remark": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 9,
        "required": false,
        "db_column": "trace_id",
        "dict_code": null,
        "field_code": "traceId",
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
        "id": -700177,
        "label": "操作模块类型",
        "remark": "操作模块类型。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 10,
        "required": true,
        "db_column": "type",
        "dict_code": null,
        "field_code": "type",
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
        "id": -700178,
        "label": "浏览器 UA",
        "remark": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 11,
        "required": false,
        "db_column": "user_agent",
        "dict_code": null,
        "field_code": "userAgent",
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
        "id": -700179,
        "label": "操作用户编号",
        "remark": "操作用户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 12,
        "required": false,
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
        "id": -700180,
        "label": "用户 IP",
        "remark": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 13,
        "required": false,
        "db_column": "user_ip",
        "dict_code": null,
        "field_code": "userIp",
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
        "id": -700182,
        "label": "日志类型",
        "remark": "日志类型。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 2,
        "required": true,
        "db_column": "log_type",
        "dict_code": null,
        "field_code": "logType",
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
        "id": -700183,
        "label": "请求方法名",
        "remark": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 3,
        "required": false,
        "db_column": "request_method",
        "dict_code": null,
        "field_code": "requestMethod",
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
        "id": -700184,
        "label": "请求地址",
        "remark": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 4,
        "required": false,
        "db_column": "request_url",
        "dict_code": null,
        "field_code": "requestUrl",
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
        "id": -700185,
        "label": "登录结果",
        "remark": "登录结果。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 5,
        "required": true,
        "db_column": "result",
        "dict_code": null,
        "field_code": "result",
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
        "id": -700186,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 6,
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
        "id": -700187,
        "label": "链路追踪编号",
        "remark": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 7,
        "required": false,
        "db_column": "trace_id",
        "dict_code": null,
        "field_code": "traceId",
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
        "id": -700188,
        "label": "浏览器 UA",
        "remark": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 8,
        "required": false,
        "db_column": "user_agent",
        "dict_code": null,
        "field_code": "userAgent",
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
        "id": -700190,
        "label": "用户 IP",
        "remark": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 10,
        "required": false,
        "db_column": "user_ip",
        "dict_code": null,
        "field_code": "userIp",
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
        "id": -700191,
        "label": "用户账号",
        "remark": "用户账号。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 11,
        "required": false,
        "db_column": "username",
        "dict_code": null,
        "field_code": "username",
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
        "id": -700192,
        "label": "应用名",
        "remark": "应用名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 1,
        "required": true,
        "db_column": "application_name",
        "dict_code": null,
        "field_code": "applicationName",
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
        "id": -700194,
        "label": "异常发生类名",
        "remark": "异常发生类名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 3,
        "required": true,
        "db_column": "exception_class_name",
        "dict_code": null,
        "field_code": "exceptionClassName",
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
        "id": -700195,
        "label": "异常发生文件",
        "remark": "异常发生文件。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 4,
        "required": true,
        "db_column": "exception_file_name",
        "dict_code": null,
        "field_code": "exceptionFileName",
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
        "id": -700196,
        "label": "异常发生行号",
        "remark": "异常发生行号。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 5,
        "required": true,
        "db_column": "exception_line_number",
        "dict_code": null,
        "field_code": "exceptionLineNumber",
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
        "id": -700197,
        "label": "异常消息",
        "remark": "异常消息。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 6,
        "required": true,
        "db_column": "exception_message",
        "dict_code": null,
        "field_code": "exceptionMessage",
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
        "id": -700198,
        "label": "异常发生方法",
        "remark": "异常发生方法。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 7,
        "required": true,
        "db_column": "exception_method_name",
        "dict_code": null,
        "field_code": "exceptionMethodName",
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
        "id": -700199,
        "label": "异常名",
        "remark": "异常名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 8,
        "required": true,
        "db_column": "exception_name",
        "dict_code": null,
        "field_code": "exceptionName",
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
        "id": -700200,
        "label": "异常根消息",
        "remark": "异常根消息。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 9,
        "required": true,
        "db_column": "exception_root_cause_message",
        "dict_code": null,
        "field_code": "exceptionRootCauseMessage",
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
        "id": -700201,
        "label": "异常栈轨迹",
        "remark": "异常栈轨迹。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 10,
        "required": true,
        "db_column": "exception_stack_trace",
        "dict_code": null,
        "field_code": "exceptionStackTrace",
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
        "id": -700202,
        "label": "异常发生时间",
        "remark": "异常发生时间。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 11,
        "required": true,
        "db_column": "exception_time",
        "dict_code": null,
        "field_code": "exceptionTime",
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
        "id": -700203,
        "label": "处理状态",
        "remark": "处理状态。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 12,
        "required": true,
        "db_column": "process_status",
        "dict_code": null,
        "field_code": "processStatus",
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
        "id": -700204,
        "label": "处理时间",
        "remark": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 13,
        "required": false,
        "db_column": "process_time",
        "dict_code": null,
        "field_code": "processTime",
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
        "id": -700206,
        "label": "请求方法名",
        "remark": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 15,
        "required": false,
        "db_column": "request_method",
        "dict_code": null,
        "field_code": "requestMethod",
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
        "id": -700207,
        "label": "请求参数",
        "remark": "请求参数。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 16,
        "required": true,
        "db_column": "request_params",
        "dict_code": null,
        "field_code": "requestParams",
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
        "id": -700208,
        "label": "请求地址",
        "remark": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 17,
        "required": false,
        "db_column": "request_url",
        "dict_code": null,
        "field_code": "requestUrl",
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
        "id": -700209,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 18,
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
        "id": -700210,
        "label": "链路追踪编号",
        "remark": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 19,
        "required": false,
        "db_column": "trace_id",
        "dict_code": null,
        "field_code": "traceId",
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
        "id": -700211,
        "label": "浏览器 UA",
        "remark": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 20,
        "required": false,
        "db_column": "user_agent",
        "dict_code": null,
        "field_code": "userAgent",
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
        "id": -700213,
        "label": "用户 IP",
        "remark": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 22,
        "required": false,
        "db_column": "user_ip",
        "dict_code": null,
        "field_code": "userIp",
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
        "id": -700214,
        "label": "应用名",
        "remark": "应用名。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 1,
        "required": true,
        "db_column": "application_name",
        "dict_code": null,
        "field_code": "applicationName",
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
        "id": -700215,
        "label": "开始请求时间",
        "remark": "开始请求时间。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 2,
        "required": true,
        "db_column": "begin_time",
        "dict_code": null,
        "field_code": "beginTime",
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
        "id": -700217,
        "label": "执行时长",
        "remark": "执行时长。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 4,
        "required": true,
        "db_column": "duration",
        "dict_code": null,
        "field_code": "duration",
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
        "id": -700218,
        "label": "结束请求时间",
        "remark": "结束请求时间。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 5,
        "required": true,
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
        "id": -700219,
        "label": "操作模块",
        "remark": "操作模块。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 6,
        "required": false,
        "db_column": "operate_module",
        "dict_code": null,
        "field_code": "operateModule",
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
        "id": -700220,
        "label": "操作名",
        "remark": "操作名。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 7,
        "required": false,
        "db_column": "operate_name",
        "dict_code": null,
        "field_code": "operateName",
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
        "id": -700221,
        "label": "操作分类",
        "remark": "操作分类。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 8,
        "required": false,
        "db_column": "operate_type",
        "dict_code": null,
        "field_code": "operateType",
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
        "id": -700222,
        "label": "请求方法名",
        "remark": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 9,
        "required": false,
        "db_column": "request_method",
        "dict_code": null,
        "field_code": "requestMethod",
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
        "id": -700223,
        "label": "请求参数",
        "remark": "请求参数。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 10,
        "required": false,
        "db_column": "request_params",
        "dict_code": null,
        "field_code": "requestParams",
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
        "id": -700224,
        "label": "请求地址",
        "remark": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 11,
        "required": false,
        "db_column": "request_url",
        "dict_code": null,
        "field_code": "requestUrl",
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
        "id": -700225,
        "label": "响应结果",
        "remark": "响应结果。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 12,
        "required": false,
        "db_column": "response_body",
        "dict_code": null,
        "field_code": "responseBody",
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
        "id": -700226,
        "label": "结果码",
        "remark": "结果码。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 13,
        "required": true,
        "db_column": "result_code",
        "dict_code": null,
        "field_code": "resultCode",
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
        "id": -700227,
        "label": "结果提示",
        "remark": "结果提示。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 14,
        "required": false,
        "db_column": "result_msg",
        "dict_code": null,
        "field_code": "resultMsg",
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
        "id": -700228,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 15,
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
        "id": -700229,
        "label": "链路追踪编号",
        "remark": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 16,
        "required": false,
        "db_column": "trace_id",
        "dict_code": null,
        "field_code": "traceId",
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
        "id": -700230,
        "label": "浏览器 UA",
        "remark": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 17,
        "required": false,
        "db_column": "user_agent",
        "dict_code": null,
        "field_code": "userAgent",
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
        "id": -700232,
        "label": "用户 IP",
        "remark": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 19,
        "required": false,
        "db_column": "user_ip",
        "dict_code": null,
        "field_code": "userIp",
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
        "id": -800155,
        "label": "操作内容。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 1,
        "query_code": "action",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800156,
        "label": "操作模块业务编号。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 2,
        "query_code": "bizId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800157,
        "label": "扩展字段。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 3,
        "query_code": "extra",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800158,
        "label": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 4,
        "query_code": "requestMethod",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800159,
        "label": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 5,
        "query_code": "requestUrl",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800160,
        "label": "操作名。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 6,
        "query_code": "subType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800161,
        "label": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 7,
        "query_code": "traceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800162,
        "label": "操作模块类型。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 8,
        "query_code": "type",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800163,
        "label": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 9,
        "query_code": "userAgent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800164,
        "label": "操作用户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 10,
        "query_code": "userId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800165,
        "label": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5030,
        "order_no": 11,
        "query_code": "userIp",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800166,
        "label": "日志类型。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 1,
        "query_code": "logType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800167,
        "label": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 2,
        "query_code": "requestMethod",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800168,
        "label": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 3,
        "query_code": "requestUrl",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800169,
        "label": "登录结果。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 4,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800170,
        "label": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 5,
        "query_code": "traceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800171,
        "label": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 6,
        "query_code": "userAgent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800172,
        "label": "登录用户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 7,
        "query_code": "userId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800173,
        "label": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 8,
        "query_code": "userIp",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800174,
        "label": "用户账号。",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 9,
        "query_code": "username",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800175,
        "label": "应用名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 1,
        "query_code": "applicationName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800176,
        "label": "异常发生类名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 2,
        "query_code": "exceptionClassName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800177,
        "label": "异常发生文件。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 3,
        "query_code": "exceptionFileName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800178,
        "label": "异常发生行号。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 4,
        "query_code": "exceptionLineNumber",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800179,
        "label": "异常消息。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 5,
        "query_code": "exceptionMessage",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800180,
        "label": "异常发生方法。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 6,
        "query_code": "exceptionMethodName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800181,
        "label": "异常名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 7,
        "query_code": "exceptionName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800182,
        "label": "异常根消息。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 8,
        "query_code": "exceptionRootCauseMessage",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800183,
        "label": "异常栈轨迹。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 9,
        "query_code": "exceptionStackTrace",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800184,
        "label": "异常发生时间。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 10,
        "query_code": "exceptionTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800185,
        "label": "处理状态。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 11,
        "query_code": "processStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800186,
        "label": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 12,
        "query_code": "processTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800187,
        "label": "处理用户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 13,
        "query_code": "processUserId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800188,
        "label": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 14,
        "query_code": "requestMethod",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800189,
        "label": "请求参数。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 15,
        "query_code": "requestParams",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800190,
        "label": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 16,
        "query_code": "requestUrl",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800191,
        "label": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 17,
        "query_code": "traceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800192,
        "label": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 18,
        "query_code": "userAgent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800193,
        "label": "异常请求用户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 19,
        "query_code": "userId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800194,
        "label": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 20,
        "query_code": "userIp",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800195,
        "label": "应用名。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 1,
        "query_code": "applicationName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800196,
        "label": "开始请求时间。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 2,
        "query_code": "beginTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800197,
        "label": "执行时长。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 3,
        "query_code": "duration",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800198,
        "label": "结束请求时间。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 4,
        "query_code": "endTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800199,
        "label": "操作模块。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 5,
        "query_code": "operateModule",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800200,
        "label": "操作名。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 6,
        "query_code": "operateName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800201,
        "label": "操作分类。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 7,
        "query_code": "operateType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800202,
        "label": "请求方法名。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 8,
        "query_code": "requestMethod",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800203,
        "label": "请求参数。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 9,
        "query_code": "requestParams",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800204,
        "label": "请求地址。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 10,
        "query_code": "requestUrl",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800205,
        "label": "响应结果。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 11,
        "query_code": "responseBody",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800206,
        "label": "结果码。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 12,
        "query_code": "resultCode",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800207,
        "label": "结果提示。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 13,
        "query_code": "resultMsg",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800208,
        "label": "链路追踪编号。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 14,
        "query_code": "traceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800209,
        "label": "浏览器 UA。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 15,
        "query_code": "userAgent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800210,
        "label": "访问用户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 16,
        "query_code": "userId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800211,
        "label": "用户 IP。",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 17,
        "query_code": "userIp",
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
        "id": -900193,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800211,
        "field_code": "userIp",
        "param_name": "userIp",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900194,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800210,
        "field_code": "userId",
        "param_name": "userId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900195,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800209,
        "field_code": "userAgent",
        "param_name": "userAgent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900196,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800208,
        "field_code": "traceId",
        "param_name": "traceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900197,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800207,
        "field_code": "resultMsg",
        "param_name": "resultMsg",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900198,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800206,
        "field_code": "resultCode",
        "param_name": "resultCode",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900199,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800205,
        "field_code": "responseBody",
        "param_name": "responseBody",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900200,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800204,
        "field_code": "requestUrl",
        "param_name": "requestUrl",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900201,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800203,
        "field_code": "requestParams",
        "param_name": "requestParams",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900202,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800202,
        "field_code": "requestMethod",
        "param_name": "requestMethod",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900203,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800201,
        "field_code": "operateType",
        "param_name": "operateType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900204,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800200,
        "field_code": "operateName",
        "param_name": "operateName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900205,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800199,
        "field_code": "operateModule",
        "param_name": "operateModule",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900206,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800198,
        "field_code": "endTime",
        "param_name": "endTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900207,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800197,
        "field_code": "duration",
        "param_name": "duration",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "GE"
    },
    {
        "id": -900208,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800196,
        "field_code": "beginTime",
        "param_name": "beginTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900209,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800195,
        "field_code": "applicationName",
        "param_name": "applicationName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900173,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800194,
        "field_code": "userIp",
        "param_name": "userIp",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900174,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800193,
        "field_code": "userId",
        "param_name": "userId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900175,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800192,
        "field_code": "userAgent",
        "param_name": "userAgent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900176,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800191,
        "field_code": "traceId",
        "param_name": "traceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900177,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800190,
        "field_code": "requestUrl",
        "param_name": "requestUrl",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900178,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800189,
        "field_code": "requestParams",
        "param_name": "requestParams",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900179,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800188,
        "field_code": "requestMethod",
        "param_name": "requestMethod",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900180,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800187,
        "field_code": "processUserId",
        "param_name": "processUserId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900181,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800186,
        "field_code": "processTime",
        "param_name": "processTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900182,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800185,
        "field_code": "processStatus",
        "param_name": "processStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900183,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800184,
        "field_code": "exceptionTime",
        "param_name": "exceptionTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900184,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800183,
        "field_code": "exceptionStackTrace",
        "param_name": "exceptionStackTrace",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900185,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800182,
        "field_code": "exceptionRootCauseMessage",
        "param_name": "exceptionRootCauseMessage",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900186,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800181,
        "field_code": "exceptionName",
        "param_name": "exceptionName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900187,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800180,
        "field_code": "exceptionMethodName",
        "param_name": "exceptionMethodName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900188,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800179,
        "field_code": "exceptionMessage",
        "param_name": "exceptionMessage",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900189,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800178,
        "field_code": "exceptionLineNumber",
        "param_name": "exceptionLineNumber",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900190,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800177,
        "field_code": "exceptionFileName",
        "param_name": "exceptionFileName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900191,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800176,
        "field_code": "exceptionClassName",
        "param_name": "exceptionClassName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900192,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800175,
        "field_code": "applicationName",
        "param_name": "applicationName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900165,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800174,
        "field_code": "username",
        "param_name": "username",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900166,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800173,
        "field_code": "userIp",
        "param_name": "userIp",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900167,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800172,
        "field_code": "userId",
        "param_name": "userId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900168,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800171,
        "field_code": "userAgent",
        "param_name": "userAgent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900169,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800170,
        "field_code": "traceId",
        "param_name": "traceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -20260818185300,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800169,
        "field_code": "result",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T18:53:00",
        "update_time": null,
        "query_operator": "ZERO_STATE"
    },
    {
        "id": -900170,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800168,
        "field_code": "requestUrl",
        "param_name": "requestUrl",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900171,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800167,
        "field_code": "requestMethod",
        "param_name": "requestMethod",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900172,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800166,
        "field_code": "logType",
        "param_name": "logType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900154,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800165,
        "field_code": "userIp",
        "param_name": "userIp",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900155,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800164,
        "field_code": "userId",
        "param_name": "userId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900156,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800163,
        "field_code": "userAgent",
        "param_name": "userAgent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900157,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800162,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900158,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800161,
        "field_code": "traceId",
        "param_name": "traceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900159,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800160,
        "field_code": "subType",
        "param_name": "subType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900160,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800159,
        "field_code": "requestUrl",
        "param_name": "requestUrl",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900161,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800158,
        "field_code": "requestMethod",
        "param_name": "requestMethod",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900162,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800157,
        "field_code": "extra",
        "param_name": "extra",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900163,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800156,
        "field_code": "bizId",
        "param_name": "bizId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900164,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800155,
        "field_code": "action",
        "param_name": "action",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_relation
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_relation, $code_studio_baseline$
[
    {
        "id": -2026081414651,
        "label": "登录用户",
        "creator": null,
        "updater": null,
        "model_id": -5029,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:59:00",
        "join_column": "user_id",
        "update_time": "2026-08-25T12:03:00",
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
        "id": -2026081414652,
        "label": "异常请求用户",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:59:00",
        "join_column": "user_id",
        "update_time": "2026-08-25T12:03:00",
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
        "id": -2026081414653,
        "label": "处理用户",
        "creator": null,
        "updater": null,
        "model_id": -5028,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:59:00",
        "join_column": "process_user_id",
        "update_time": "2026-08-25T12:03:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "processUser",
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
        "id": -2026081414654,
        "label": "请求用户",
        "creator": null,
        "updater": null,
        "model_id": -5027,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:59:00",
        "join_column": "user_id",
        "update_time": "2026-08-25T12:03:00",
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
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_group
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_group, $code_studio_baseline$
[
    {
        "id": -202608201221001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200007,
        "group_code": "loggerConstants",
        "create_time": "2026-08-20T12:21:00",
        "description": "系统日志功能使用的业务常量。",
        "object_name": "LoggerConstants",
        "update_time": "2026-08-20T12:21:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201222001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:21:00",
        "description": "登录结果字典编码。",
        "update_time": "2026-08-20T12:21:00",
        "constant_name": "LOGIN_RESULT_DICT_TYPE",
        "constant_value": "system_login_result",
        "constant_group_id": -202608201221001
    },
    {
        "id": -202608201222002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "INT",
        "create_time": "2026-08-20T12:21:00",
        "description": "API 错误日志的初始处理状态。",
        "update_time": "2026-08-20T12:21:00",
        "constant_name": "INITIAL_PROCESS_STATUS",
        "constant_value": "0",
        "constant_group_id": -202608201221001
    },
    {
        "id": -202608201222003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "INT",
        "create_time": "2026-08-20T12:21:00",
        "description": "API 错误日志不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:21:00",
        "constant_name": "API_ERROR_LOG_NOT_FOUND",
        "constant_value": "1001002000",
        "constant_group_id": -202608201221001
    },
    {
        "id": -202608201222004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "INT",
        "create_time": "2026-08-20T12:21:00",
        "description": "API 错误日志已处理时返回的业务错误码。",
        "update_time": "2026-08-20T12:21:00",
        "constant_name": "API_ERROR_LOG_PROCESSED",
        "constant_value": "1001002001",
        "constant_group_id": -202608201221001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608202135004,
        "kind": "STRUCTURE",
        "name": "日志分页参数",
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
        "dto_code": "loggerPageRequest",
        "class_name": "PageRequest",
        "feature_id": -202608221200007,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:35:00",
        "description": "日志路由解析后的分页参数。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202135003,
        "kind": "OUTPUT",
        "name": "操作日志扩展信息",
        "fields": [
            {
                "name": "result",
                "schema": {
                    "type": "string",
                    "description": "操作结果。"
                },
                "sourcePath": "result",
                "description": "操作结果。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "resultDesc",
                "schema": {
                    "type": "string",
                    "description": "操作结果说明。"
                },
                "sourcePath": "resultDesc",
                "description": "操作结果说明。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "operatorUsername",
                "schema": {
                    "type": "string",
                    "description": "操作用户名称。"
                },
                "sourcePath": "operatorUsername",
                "description": "操作用户名称。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "operationType",
                "schema": {
                    "type": "string",
                    "description": "操作类型。"
                },
                "sourcePath": "operationType",
                "description": "操作类型。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "operationTypeDesc",
                "schema": {
                    "type": "string",
                    "description": "操作类型说明。"
                },
                "sourcePath": "operationTypeDesc",
                "description": "操作类型说明。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "operationObject",
                "schema": {
                    "type": "string",
                    "description": "操作对象。"
                },
                "sourcePath": "operationObject",
                "description": "操作对象。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "sourceType",
                "schema": {
                    "type": "string",
                    "description": "来源类型。"
                },
                "sourcePath": "sourceType",
                "description": "来源类型。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "sourceId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "来源编号。"
                },
                "sourcePath": "sourceId",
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
                "description": "来源编号。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "occurredAt",
                "schema": {
                    "type": "string",
                    "description": "发生时间。"
                },
                "sourcePath": "occurredAt",
                "description": "发生时间。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "params",
                "schema": {
                    "type": "object",
                    "description": "操作参数。"
                },
                "sourcePath": "params",
                "description": "操作参数。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_MAP"
                }
            },
            {
                "name": "attributes",
                "schema": {
                    "type": "object",
                    "description": "操作属性。"
                },
                "sourcePath": "attributes",
                "description": "操作属性。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_MAP"
                }
            },
            {
                "name": "error",
                "schema": {
                    "type": "string",
                    "description": "错误信息。"
                },
                "sourcePath": "error",
                "description": "错误信息。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "operateLogExtra",
        "class_name": "OperateLogExtra",
        "feature_id": -202608221200007,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:35:00",
        "description": "操作日志记录的结构化扩展信息。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202135002,
        "kind": "OUTPUT",
        "name": "登录日志分页行",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "登录日志编号。"
                },
                "sourcePath": "id",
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
                "description": "登录日志编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "username",
                "schema": {
                    "type": "string",
                    "description": "登录账号。"
                },
                "sourcePath": "username",
                "description": "登录账号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "loginTime",
                "schema": {
                    "type": "string",
                    "description": "登录时间。"
                },
                "sourcePath": "loginTime",
                "description": "登录时间。",
                "nullability": "NON_NULL"
            },
            {
                "name": "loginIp",
                "schema": {
                    "type": "string",
                    "description": "登录 IP。"
                },
                "sourcePath": "loginIp",
                "description": "登录 IP。",
                "nullability": "NON_NULL"
            },
            {
                "name": "result",
                "schema": {
                    "type": "string",
                    "description": "登录结果。"
                },
                "sourcePath": "result",
                "description": "登录结果。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "loginLogPageRow",
        "class_name": "LoginLogPageRow",
        "feature_id": -202608221200007,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:35:00",
        "description": "登录日志分页响应行。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202135001,
        "kind": "OUTPUT",
        "name": "操作日志分页行",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "操作日志编号。"
                },
                "sourcePath": "id",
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
                "description": "操作日志编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "operateTime",
                "schema": {
                    "type": "string",
                    "description": "操作时间。"
                },
                "sourcePath": "operateTime",
                "description": "操作时间。",
                "nullability": "NON_NULL"
            },
            {
                "name": "operator",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "操作用户编号。"
                },
                "sourcePath": "operator",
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
                "description": "操作用户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "subType",
                "schema": {
                    "type": "string",
                    "description": "操作子类型。"
                },
                "sourcePath": "subType",
                "description": "操作子类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "type",
                "schema": {
                    "type": "string",
                    "description": "操作类型。"
                },
                "sourcePath": "type",
                "description": "操作类型。",
                "nullability": "NON_NULL"
            },
            {
                "name": "action",
                "schema": {
                    "type": "string",
                    "description": "操作内容。"
                },
                "sourcePath": "action",
                "description": "操作内容。",
                "nullability": "NON_NULL"
            },
            {
                "name": "extra",
                "schema": {
                    "typeRef": {
                        "dtoCode": "operateLogExtra"
                    },
                    "description": "操作扩展信息。"
                },
                "sourcePath": "extra",
                "description": "操作扩展信息。",
                "nullability": "NULLABLE"
            },
            {
                "name": "userIp",
                "schema": {
                    "type": "string",
                    "description": "用户 IP。"
                },
                "sourcePath": "userIp",
                "description": "用户 IP。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "operateLogPageRow",
        "class_name": "OperateLogPageRow",
        "feature_id": -202608221200007,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:35:00",
        "description": "操作日志分页响应行。",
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

