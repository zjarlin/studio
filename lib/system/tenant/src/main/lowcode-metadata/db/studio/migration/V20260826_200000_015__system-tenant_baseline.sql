INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700015,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:13:20",
        "display_name": "租户",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700015,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "menuPathPrefixes": [
                    "/system/tenant"
                ]
            },
            "description": "租户和租户套餐。",
            "scanPackage": "site.addzero.biz.system.tenant",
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
        "id": -202608221200002,
        "name": "租户管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700015,
        "create_time": "2026-08-22T12:00:00",
        "description": "租户和租户套餐。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "tenant"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5044,
        "name": "租户套餐",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "TenantPackage",
        "feature_id": -202608221200002,
        "model_code": "tenantPackage",
        "model_type": "ENTITY",
        "table_name": "system_tenant_package",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:09:00",
        "route_config": {
            "path": "/system/tenant-package",
            "tree": null,
            "excel": null,
            "className": "TenantPackage",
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
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "menuIds",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": "integer",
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
        "id": -5043,
        "name": "租户",
        "remark": "由版本化元数据生成租户实体与后台 CRUD 接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "Tenant",
        "feature_id": -202608221200002,
        "model_code": "tenant",
        "model_type": "ENTITY",
        "table_name": "system_tenant",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-18T19:40:00",
        "route_config": {
            "path": "/system/tenant",
            "tree": null,
            "excel": null,
            "className": "Tenant",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "contactUser.id",
                "contactUser.nickname",
                "contactUser.realname",
                "contactUser.username",
                "contactUserId",
                "tenantPackage.*",
                "tenantPackageId"
            ],
            "properties": [
                {
                    "name": "accountCount",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "contactMobile",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "contactName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "contactUser",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "contactUserId",
                    "type": "integer",
                    "format": "int64",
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
                    "name": "expireTime",
                    "type": "string",
                    "format": "date-time",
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
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": "common_status"
                },
                {
                    "name": "tenantPackage",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "tenantPackageId",
                    "type": "integer",
                    "format": "int64",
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
                    "name": "websites",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": "string",
                    "dictionaryCode": null
                }
            ],
            "description": "租户实体。\n\n用于多租户系统中标识和管理不同租户的基本信息、联系方式、状态和配额。",
            "queryFields": [
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "accountCount",
                    "parameterName": "accountCount",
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
                    "propertyName": "contactMobile",
                    "parameterName": "contactMobile",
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
                    "propertyName": "contactName",
                    "parameterName": "contactName",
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
                    "propertyName": "contactUserId",
                    "parameterName": "contactUserId",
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
                    "description": null,
                    "propertyName": "expireTime",
                    "parameterName": "expireTime",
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
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "tenantPackageId",
                    "parameterName": "tenantPackageId",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "contactUser.password"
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
        "id": -700052,
        "label": "套餐名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5044,
        "order_no": 1,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:09:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700053,
        "label": "套餐备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5044,
        "order_no": 2,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:09:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700054,
        "label": "套餐状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5044,
        "order_no": 3,
        "required": true,
        "db_column": "status",
        "dict_code": "common_status",
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:09:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400053,
        "label": "菜单编号集合",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5044,
        "order_no": 4,
        "required": false,
        "db_column": "menu_ids",
        "dict_code": null,
        "field_code": "menuIds",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<Long>",
        "natural_key": false,
        "update_time": "2026-08-25T12:09:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700055,
        "label": "账号数量上限",
        "remark": "租户可创建的账号数量上限，为空表示不限制账号数量。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 1,
        "required": false,
        "db_column": "account_count",
        "dict_code": null,
        "field_code": "accountCount",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-18T19:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700056,
        "label": "联系人手机号",
        "remark": "联系人手机号。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 2,
        "required": false,
        "db_column": "contact_mobile",
        "dict_code": null,
        "field_code": "contactMobile",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T19:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700057,
        "label": "联系人姓名",
        "remark": "联系人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 3,
        "required": false,
        "db_column": "contact_name",
        "dict_code": null,
        "field_code": "contactName",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T19:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700059,
        "label": "租户过期时间",
        "remark": "租户服务的到期时间，为空表示永久有效。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 5,
        "required": false,
        "db_column": "expire_time",
        "dict_code": null,
        "field_code": "expireTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-18T19:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700060,
        "label": "租户名称",
        "remark": "租户名称。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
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
        "update_time": "2026-08-18T19:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700061,
        "label": "租户状态",
        "remark": "租户状态。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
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
        "update_time": "2026-08-18T19:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081400063,
        "label": "绑定网站域名",
        "remark": "租户绑定的网站域名列表。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 16,
        "required": false,
        "db_column": "websites",
        "dict_code": null,
        "field_code": "websites",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-18T19:40:00",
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
        "id": -800048,
        "label": "套餐名称",
        "creator": null,
        "updater": null,
        "model_id": -5044,
        "order_no": 1,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:09:00"
    },
    {
        "id": -800049,
        "label": "套餐备注",
        "creator": null,
        "updater": null,
        "model_id": -5044,
        "order_no": 2,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:09:00"
    },
    {
        "id": -800050,
        "label": "套餐状态",
        "creator": null,
        "updater": null,
        "model_id": -5044,
        "order_no": 3,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:09:00"
    },
    {
        "id": -800051,
        "label": "账号数量上限",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 1,
        "query_code": "accountCount",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    },
    {
        "id": -800052,
        "label": "联系人手机号",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 2,
        "query_code": "contactMobile",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    },
    {
        "id": -800053,
        "label": "联系人姓名",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 3,
        "query_code": "contactName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    },
    {
        "id": -800054,
        "label": "联系人用户编号",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 4,
        "query_code": "contactUserId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    },
    {
        "id": -800055,
        "label": "租户过期时间",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 5,
        "query_code": "expireTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    },
    {
        "id": -800056,
        "label": "租户名称",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 6,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    },
    {
        "id": -800057,
        "label": "租户状态",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 7,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    },
    {
        "id": -800058,
        "label": "租户套餐编号",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 8,
        "query_code": "tenantPackageId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T19:40:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query_condition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query_condition, $code_studio_baseline$
[
    {
        "id": -900051,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800058,
        "field_code": "tenantPackageId",
        "param_name": "tenantPackageId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900052,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800057,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900053,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800056,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900054,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800055,
        "field_code": "expireTime",
        "param_name": "expireTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900055,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800054,
        "field_code": "contactUserId",
        "param_name": "contactUserId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900056,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800053,
        "field_code": "contactName",
        "param_name": "contactName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900057,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800052,
        "field_code": "contactMobile",
        "param_name": "contactMobile",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900058,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800051,
        "field_code": "accountCount",
        "param_name": "accountCount",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900048,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800050,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900049,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800049,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900050,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800048,
        "field_code": "name",
        "param_name": "name",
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
        "id": -2026081508101,
        "label": "联系人用户。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-15T08:10:00",
        "join_column": "contact_user_id",
        "update_time": "2026-08-15T08:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "contactUser",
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
        "id": -2026081508102,
        "label": "租户套餐。",
        "creator": null,
        "updater": null,
        "model_id": -5043,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-15T08:10:00",
        "join_column": "package_id",
        "update_time": "2026-08-15T08:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "tenantPackage",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5044,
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
        "id": -202608201224001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200002,
        "group_code": "tenantConstants",
        "create_time": "2026-08-20T12:24:00",
        "description": "租户管理功能使用的业务常量。",
        "object_name": "TenantConstants",
        "update_time": "2026-08-20T12:24:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201225001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "INT",
        "create_time": "2026-08-20T12:24:00",
        "description": "已启用的租户状态。",
        "update_time": "2026-08-20T12:24:00",
        "constant_name": "ENABLED_STATUS",
        "constant_value": "1",
        "constant_group_id": -202608201224001
    },
    {
        "id": -202608201225002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "INT",
        "create_time": "2026-08-20T12:24:00",
        "description": "租户站点解析允许返回的最大匹配数量。",
        "update_time": "2026-08-20T12:24:00",
        "constant_name": "MAX_MATCH_COUNT",
        "constant_value": "2",
        "constant_group_id": -202608201224001
    },
    {
        "id": -202608201225003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "INT",
        "create_time": "2026-08-20T12:24:00",
        "description": "租户站点地址允许的最大字符数。",
        "update_time": "2026-08-20T12:24:00",
        "constant_name": "MAX_WEBSITE_LENGTH",
        "constant_value": "512",
        "constant_group_id": -202608201224001
    },
    {
        "id": -202608201225004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "INT",
        "create_time": "2026-08-20T12:24:00",
        "description": "租户站点匹配冲突时返回的业务状态码。",
        "update_time": "2026-08-20T12:24:00",
        "constant_name": "TENANT_SITE_CONFLICT",
        "constant_value": "409",
        "constant_group_id": -202608201224001
    },
    {
        "id": -202608201225005,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:24:00",
        "description": "租户站点标识不允许包含的字符。",
        "update_time": "2026-08-20T12:24:00",
        "constant_name": "FORBIDDEN_WEBSITE_CHARACTERS",
        "constant_value": "/?#",
        "constant_group_id": -202608201224001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608202130001,
        "kind": "STRUCTURE",
        "name": "租户站点摘要",
        "fields": [
            {
                "name": "id",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "id",
                "description": "编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "name",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "name",
                "description": "名称",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "tenantSiteSummary",
        "class_name": "TenantSiteSummary",
        "feature_id": -202608221200002,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:30:00",
        "description": "公开登录初始化所需的最小租户信息。",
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

