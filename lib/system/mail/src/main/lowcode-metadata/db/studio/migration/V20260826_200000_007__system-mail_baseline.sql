INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700011,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:12:40",
        "display_name": "邮件",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700011,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "menuPathPrefixes": [
                    "/system/messages/mail"
                ],
                "dictionaryTypePrefixes": [
                    "system_mail_"
                ]
            },
            "description": "邮件账户、模板和发送日志。",
            "scanPackage": "site.addzero.biz.system.mail",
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
        "id": -202608221200006,
        "name": "邮件管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700011,
        "create_time": "2026-08-22T12:00:00",
        "description": "邮件账户、模板和发送日志。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "mail"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5033,
        "name": "邮件模板",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "MailTemplate",
        "feature_id": -202608221200006,
        "model_code": "mailTemplate",
        "model_type": "ENTITY",
        "table_name": "system_mail_template",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:05:00",
        "route_config": {
            "path": "/system/mail-template",
            "tree": null,
            "excel": null,
            "className": "MailTemplate",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "account.*",
                "accountId"
            ],
            "properties": [
                {
                    "name": "account",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "accountId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "code",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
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
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "nickname",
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
                    "name": "title",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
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
                }
            ],
            "description": null,
            "queryFields": [
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "accountId",
                    "parameterName": "accountId",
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
                    "operator": "LIKE",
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
                    "propertyName": "nickname",
                    "parameterName": "nickname",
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
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "title",
                    "parameterName": "title",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "account.password"
            ],
            "customOperations": [
                {
                    "name": "创建测试邮件记录",
                    "path": "/system/mail-template/send-mail",
                    "method": "POST",
                    "transport": "HTTP",
                    "parameters": [
                    ],
                    "callContext": true,
                    "description": "按模板和收件人创建测试邮件发送记录。",
                    "requestBody": {
                        "schema": {
                            "typeRef": {
                                "dtoCode": "mailTemplateSend"
                            }
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": "邮件模板编码、模板参数与收件邮箱。"
                    },
                    "responseBody": {
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": "创建的邮件日志编号。"
                    },
                    "authenticated": true,
                    "operationCode": "createTestMailLog",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                },
                {
                    "name": "查询可用邮件模板",
                    "path": "/system/mail-template/simple-list",
                    "method": "GET",
                    "transport": "HTTP",
                    "parameters": [
                    ],
                    "callContext": true,
                    "description": "查询当前可用的邮件模板。",
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": "array",
                            "items": {
                                "typeRef": {
                                    "dtoCode": "",
                                    "modelCode": "mailTemplate"
                                }
                            }
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": "当前可用的邮件模板列表。"
                    },
                    "authenticated": true,
                    "operationCode": "findEnabledTemplates",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                }
            ],
            "enabledOperations": [
                "CREATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION",
                "PAGE",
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
        "id": -5032,
        "name": "邮件发送日志",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "MailLog",
        "feature_id": -202608221200006,
        "model_code": "mailLog",
        "model_type": "ENTITY",
        "table_name": "system_mail_log",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:05:00",
        "route_config": {
            "path": "/system/mail-log",
            "tree": null,
            "excel": null,
            "className": "MailLog",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "account.*",
                "accountId",
                "template.*",
                "template.account.*",
                "template.accountId",
                "templateId"
            ],
            "properties": [
                {
                    "name": "account",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "accountId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "bccMails",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "ccMails",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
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
                    "name": "fromMail",
                    "type": "string",
                    "format": null,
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
                    "name": "sendException",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "sendMessageId",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "sendStatus",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "sendTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "template",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "templateId",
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
                    "name": "toMails",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": "string",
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
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "userType",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": null,
            "queryFields": [
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "accountId",
                    "parameterName": "accountId",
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
                    "propertyName": "fromMail",
                    "parameterName": "fromMail",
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
                    "propertyName": "sendException",
                    "parameterName": "sendException",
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
                    "propertyName": "sendMessageId",
                    "parameterName": "sendMessageId",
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
                    "propertyName": "sendStatus",
                    "parameterName": "sendStatus",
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
                    "propertyName": "sendTime",
                    "parameterName": "sendTime",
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
                    "propertyName": "templateId",
                    "parameterName": "templateId",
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
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "userId",
                    "parameterName": "userId",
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
                    "propertyName": "userType",
                    "parameterName": "userType",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "account.password",
                "template.account.password"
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
        "id": -5031,
        "name": "邮件账号",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "MailAccount",
        "feature_id": -202608221200006,
        "model_code": "mailAccount",
        "model_type": "ENTITY",
        "table_name": "system_mail_account",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:05:00",
        "route_config": {
            "path": "/system/mail-account",
            "tree": null,
            "excel": null,
            "className": "MailAccount",
            "aliasPaths": [
            ],
            "fetchPaths": [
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
                    "name": "host",
                    "type": "string",
                    "format": null,
                    "required": true,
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
                    "name": "mail",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "password",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "port",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "sslEnable",
                    "type": "boolean",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "starttlsEnable",
                    "type": "boolean",
                    "format": null,
                    "required": false,
                    "description": null,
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
                    "name": "username",
                    "type": "string",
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
                    "propertyName": "host",
                    "parameterName": "host",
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
                    "propertyName": "mail",
                    "parameterName": "mail",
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
                    "propertyName": "password",
                    "parameterName": "password",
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
                    "propertyName": "port",
                    "parameterName": "port",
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
                    "propertyName": "sslEnable",
                    "parameterName": "sslEnable",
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
                    "propertyName": "starttlsEnable",
                    "parameterName": "starttlsEnable",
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
                    "propertyName": "username",
                    "parameterName": "username",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "password"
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
        "id": -700143,
        "label": "模板编码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 2,
        "required": true,
        "db_column": "code",
        "dict_code": null,
        "field_code": "code",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700144,
        "label": "模板内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 3,
        "required": true,
        "db_column": "content",
        "dict_code": null,
        "field_code": "content",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700145,
        "label": "模板名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 4,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700146,
        "label": "发件人昵称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 5,
        "required": false,
        "db_column": "nickname",
        "dict_code": null,
        "field_code": "nickname",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700147,
        "label": "备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 6,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700148,
        "label": "状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 7,
        "required": true,
        "db_column": "status",
        "dict_code": "common_status",
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700149,
        "label": "邮件标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 8,
        "required": true,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400151,
        "label": "模板参数名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 90,
        "required": false,
        "db_column": "params",
        "dict_code": null,
        "field_code": "params",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700151,
        "label": "邮件正文",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 2,
        "required": false,
        "db_column": "content",
        "dict_code": null,
        "field_code": "content",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700152,
        "label": "发件邮箱",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 3,
        "required": false,
        "db_column": "from_mail",
        "dict_code": null,
        "field_code": "fromMail",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700153,
        "label": "发送异常",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 4,
        "required": false,
        "db_column": "send_exception",
        "dict_code": null,
        "field_code": "sendException",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700154,
        "label": "发送消息编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 5,
        "required": false,
        "db_column": "send_message_id",
        "dict_code": null,
        "field_code": "sendMessageId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700155,
        "label": "发送状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 6,
        "required": false,
        "db_column": "send_status",
        "dict_code": null,
        "field_code": "sendStatus",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700156,
        "label": "发送时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 7,
        "required": false,
        "db_column": "send_time",
        "dict_code": null,
        "field_code": "sendTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700158,
        "label": "邮件标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 9,
        "required": false,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700159,
        "label": "用户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 10,
        "required": false,
        "db_column": "user_id",
        "dict_code": null,
        "field_code": "userId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700160,
        "label": "用户类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 11,
        "required": false,
        "db_column": "user_type",
        "dict_code": null,
        "field_code": "userType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400164,
        "label": "收件人",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 90,
        "required": false,
        "db_column": "to_mails",
        "dict_code": null,
        "field_code": "toMails",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400156,
        "label": "抄送收件人",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 91,
        "required": false,
        "db_column": "cc_mails",
        "dict_code": null,
        "field_code": "ccMails",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400155,
        "label": "密送收件人",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 92,
        "required": false,
        "db_column": "bcc_mails",
        "dict_code": null,
        "field_code": "bccMails",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081409007,
        "label": "模板参数",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 93,
        "required": false,
        "db_column": "params",
        "dict_code": null,
        "field_code": "params",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "Map<String, String>",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700161,
        "label": "SMTP 服务器地址",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 1,
        "required": true,
        "db_column": "host",
        "dict_code": null,
        "field_code": "host",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700162,
        "label": "发件邮箱",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 2,
        "required": true,
        "db_column": "mail",
        "dict_code": null,
        "field_code": "mail",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700163,
        "label": "邮箱密码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 3,
        "required": false,
        "db_column": "password",
        "dict_code": null,
        "field_code": "password",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700164,
        "label": "SMTP 服务器端口",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 4,
        "required": true,
        "db_column": "port",
        "dict_code": null,
        "field_code": "port",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700165,
        "label": "是否启用 SSL",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 5,
        "required": false,
        "db_column": "ssl_enable",
        "dict_code": null,
        "field_code": "sslEnable",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700166,
        "label": "是否启用 STARTTLS",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 6,
        "required": false,
        "db_column": "starttls_enable",
        "dict_code": null,
        "field_code": "starttlsEnable",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700167,
        "label": "用户名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 7,
        "required": false,
        "db_column": "username",
        "dict_code": null,
        "field_code": "username",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:05:00",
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
        "id": -800129,
        "label": "邮件账号编号",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 1,
        "query_code": "accountId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800130,
        "label": "模板编码",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 2,
        "query_code": "code",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800131,
        "label": "模板内容",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 3,
        "query_code": "content",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800132,
        "label": "模板名称",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 4,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800133,
        "label": "发件人昵称",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 5,
        "query_code": "nickname",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800134,
        "label": "备注",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 6,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800135,
        "label": "状态",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 7,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800136,
        "label": "邮件标题",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 8,
        "query_code": "title",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800137,
        "label": "邮件账号编号",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 1,
        "query_code": "accountId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800138,
        "label": "邮件正文",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 2,
        "query_code": "content",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800139,
        "label": "发件邮箱",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 3,
        "query_code": "fromMail",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800140,
        "label": "发送异常",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 4,
        "query_code": "sendException",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800141,
        "label": "发送消息编号",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 5,
        "query_code": "sendMessageId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800142,
        "label": "发送状态",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 6,
        "query_code": "sendStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800143,
        "label": "发送时间",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 7,
        "query_code": "sendTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800144,
        "label": "邮件模板编号",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 8,
        "query_code": "templateId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800145,
        "label": "邮件标题",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 9,
        "query_code": "title",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800146,
        "label": "用户编号",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 10,
        "query_code": "userId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800147,
        "label": "用户类型",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 11,
        "query_code": "userType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800148,
        "label": "SMTP 服务器地址",
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 1,
        "query_code": "host",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800149,
        "label": "发件邮箱",
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 2,
        "query_code": "mail",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800150,
        "label": "邮箱密码",
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 3,
        "query_code": "password",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800151,
        "label": "SMTP 服务器端口",
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 4,
        "query_code": "port",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800152,
        "label": "是否启用 SSL",
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 5,
        "query_code": "sslEnable",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800153,
        "label": "是否启用 STARTTLS",
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 6,
        "query_code": "starttlsEnable",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    },
    {
        "id": -800154,
        "label": "用户名",
        "creator": null,
        "updater": null,
        "model_id": -5031,
        "order_no": 7,
        "query_code": "username",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:05:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query_condition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query_condition, $code_studio_baseline$
[
    {
        "id": -900147,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800154,
        "field_code": "username",
        "param_name": "username",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900148,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800153,
        "field_code": "starttlsEnable",
        "param_name": "starttlsEnable",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900149,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800152,
        "field_code": "sslEnable",
        "param_name": "sslEnable",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900150,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800151,
        "field_code": "port",
        "param_name": "port",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900151,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800150,
        "field_code": "password",
        "param_name": "password",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900152,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800149,
        "field_code": "mail",
        "param_name": "mail",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900153,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800148,
        "field_code": "host",
        "param_name": "host",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900136,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800147,
        "field_code": "userType",
        "param_name": "userType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900137,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800146,
        "field_code": "userId",
        "param_name": "userId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900138,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800145,
        "field_code": "title",
        "param_name": "title",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900139,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800144,
        "field_code": "templateId",
        "param_name": "templateId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900140,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800143,
        "field_code": "sendTime",
        "param_name": "sendTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900141,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800142,
        "field_code": "sendStatus",
        "param_name": "sendStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900142,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800141,
        "field_code": "sendMessageId",
        "param_name": "sendMessageId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900143,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800140,
        "field_code": "sendException",
        "param_name": "sendException",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900144,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800139,
        "field_code": "fromMail",
        "param_name": "fromMail",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900145,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800138,
        "field_code": "content",
        "param_name": "content",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900146,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800137,
        "field_code": "accountId",
        "param_name": "accountId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900128,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800136,
        "field_code": "title",
        "param_name": "title",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900129,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800135,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900130,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800134,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900131,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800133,
        "field_code": "nickname",
        "param_name": "nickname",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900132,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800132,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900133,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800131,
        "field_code": "content",
        "param_name": "content",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900134,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800130,
        "field_code": "code",
        "param_name": "code",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900135,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800129,
        "field_code": "accountId",
        "param_name": "accountId",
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
        "id": -2026081409504,
        "label": "邮件账号",
        "creator": null,
        "updater": null,
        "model_id": -5033,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T09:00:00",
        "join_column": "account_id",
        "update_time": "2026-08-25T12:05:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "account",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5031,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081409505,
        "label": "邮件账号",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T09:00:00",
        "join_column": "account_id",
        "update_time": "2026-08-25T12:05:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "account",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5031,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081409506,
        "label": "邮件模板",
        "creator": null,
        "updater": null,
        "model_id": -5032,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T09:00:00",
        "join_column": "template_id",
        "update_time": "2026-08-25T12:05:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "template",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5033,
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
        "id": -202608201222001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200006,
        "group_code": "mailConstants",
        "create_time": "2026-08-20T12:22:00",
        "description": "邮件管理功能使用的业务常量。",
        "object_name": "MailConstants",
        "update_time": "2026-08-20T12:22:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201223001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "INT",
        "create_time": "2026-08-20T12:22:00",
        "description": "已启用的邮件账号状态。",
        "update_time": "2026-08-20T12:22:00",
        "constant_name": "ENABLED_STATUS",
        "constant_value": "1",
        "constant_group_id": -202608201222001
    },
    {
        "id": -202608201223002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "INT",
        "create_time": "2026-08-20T12:22:00",
        "description": "邮件发送日志使用的管理员用户类型。",
        "update_time": "2026-08-20T12:22:00",
        "constant_name": "ADMIN_USER_TYPE",
        "constant_value": "1",
        "constant_group_id": -202608201222001
    },
    {
        "id": -202608201223003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "INT",
        "create_time": "2026-08-20T12:22:00",
        "description": "邮件发送成功状态。",
        "update_time": "2026-08-20T12:22:00",
        "constant_name": "MAIL_SEND_SUCCESS",
        "constant_value": "10",
        "constant_group_id": -202608201222001
    },
    {
        "id": -202608201223004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "INT",
        "create_time": "2026-08-20T12:22:00",
        "description": "邮件管理通用业务错误码。",
        "update_time": "2026-08-20T12:22:00",
        "constant_name": "COMMON_BUSINESS_ERROR",
        "constant_value": "1002000999",
        "constant_group_id": -202608201222001
    },
    {
        "id": -202608201223005,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "value_type": "INT",
        "create_time": "2026-08-20T12:22:00",
        "description": "邮件模板不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:22:00",
        "constant_name": "MAIL_TEMPLATE_NOT_FOUND",
        "constant_value": "1002000999",
        "constant_group_id": -202608201222001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608202132001,
        "kind": "INPUT",
        "name": "邮件模板发送命令",
        "fields": [
            {
                "name": "templateCode",
                "schema": {
                    "type": "string",
                    "description": "邮件模板编码。"
                },
                "sourcePath": "templateCode",
                "description": "邮件模板编码。",
                "nullability": "NULLABLE"
            },
            {
                "name": "mail",
                "schema": {
                    "type": "string",
                    "description": "单个收件邮箱。"
                },
                "sourcePath": "mail",
                "description": "单个收件邮箱。",
                "nullability": "NULLABLE"
            },
            {
                "name": "mails",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "string"
                    },
                    "description": "批量收件邮箱。"
                },
                "sourcePath": "mails",
                "description": "批量收件邮箱。",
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
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "mailTemplateSend",
        "class_name": "MailTemplateSendCommand",
        "feature_id": -202608221200006,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:32:00",
        "description": "使用邮件模板发送测试邮件的输入。",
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
        "id": -202608202132002,
        "name": "邮件应用服务",
        "path": "/system/mail-template",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "MailApplicationService",
        "feature_id": -202608221200006,
        "operations": [
            {
                "name": "查询可用邮件模板",
                "path": "/system/mail-template/simple-list",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "callContext": true,
                "description": "查询当前可用的邮件模板。",
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "mailTemplate"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "findEnabledTemplates",
                "implementation": "SERVICE_ONLY",
                "responseEnvelope": true
            },
            {
                "name": "创建测试邮件记录",
                "path": "/system/mail-template/send-mail",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "callContext": true,
                "description": "按模板和收件人创建测试邮件发送记录。",
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "mailTemplateSend"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int64"
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "createTestMailLog",
                "implementation": "SERVICE_ONLY",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-20T21:32:00",
        "description": "查询可用邮件模板并创建测试邮件发送记录。",
        "update_time": "2026-08-21T18:17:00",
        "contract_code": "mailApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);

