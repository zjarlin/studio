INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700006,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:11:00",
        "display_name": "业务项目",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700006,
        "spec": {
            "kind": "BUSINESS",
            "dataScope": {
            },
            "description": "通用项目聚合能力。",
            "scanPackage": "site.addzero.biz.iot.project",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero.biz.iot",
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
        "id": -202608221200014,
        "name": "项目管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700006,
        "create_time": "2026-08-22T12:00:00",
        "description": "通用业务项目聚合。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "project"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5015,
        "name": "项目",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "class_name": "IotProject",
        "feature_id": -202608221200014,
        "model_code": "iotProject",
        "model_type": "ENTITY",
        "table_name": "iot_project",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:11:00",
        "route_config": {
            "path": "/iot/project",
            "tree": null,
            "excel": null,
            "className": "IotProject",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "userIds",
                "users.id",
                "users.nickname",
                "users.realname",
                "users.username"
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
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "description",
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
                    "description": null,
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "users",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": "object",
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
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "description",
                    "parameterName": "description",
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
            "baseMode": "INHERITED",
            "baseModels": [
                "NODE",
                "CREATE_TIME",
                "UPDATE_TIME",
                "AUDIT",
                "DELETED",
                "STATUS",
                "DESCRIPTION"
            ],
            "sourceMode": "GENERATED",
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query, $code_studio_baseline$
[
    {
        "id": -800259,
        "label": "项目描述",
        "creator": null,
        "updater": null,
        "model_id": -5015,
        "order_no": 1,
        "query_code": "description",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:11:00"
    },
    {
        "id": -800260,
        "label": "项目名称",
        "creator": null,
        "updater": null,
        "model_id": -5015,
        "order_no": 2,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:11:00"
    },
    {
        "id": -800261,
        "label": "项目状态",
        "creator": null,
        "updater": null,
        "model_id": -5015,
        "order_no": 3,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:11:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query_condition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query_condition, $code_studio_baseline$
[
    {
        "id": -900257,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800261,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900258,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800260,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900259,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800259,
        "field_code": "description",
        "param_name": "description",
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
        "id": -2026081414706,
        "label": "项目成员",
        "creator": null,
        "updater": null,
        "model_id": -5015,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": "iot_project_do_user_mapping",
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-25T12:11:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "users",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "iot_project_do_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "user_id"
    }
]
$code_studio_baseline$::jsonb);
