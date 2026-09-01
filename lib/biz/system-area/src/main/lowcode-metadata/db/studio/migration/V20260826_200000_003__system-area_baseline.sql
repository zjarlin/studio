INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700007,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:11:40",
        "display_name": "行政区划",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700007,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "menuPathPrefixes": [
                    "/system/area"
                ]
            },
            "description": "区域基础数据。",
            "scanPackage": "site.addzero.biz.system.area",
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
        "id": -202608221200013,
        "name": "行政区划",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700007,
        "create_time": "2026-08-22T12:00:00",
        "description": "区域基础数据。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "area"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5022,
        "name": "地区",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "Area",
        "feature_id": -202608221200013,
        "model_code": "area",
        "model_type": "ENTITY",
        "table_name": "system_area",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:01:00",
        "route_config": {
            "path": "/system/area",
            "tree": null,
            "excel": null,
            "className": "Area",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "children",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "leafFlag",
                    "type": "boolean",
                    "format": null,
                    "required": true,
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
                    "name": "parent",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "parentId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "type",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": null,
            "queryFields": [
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "leafFlag",
                    "parameterName": "leafFlag",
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
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "parentId",
                    "parameterName": "parentId",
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
                    "propertyName": "type",
                    "parameterName": "type",
                    "endParameterName": null
                }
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
            "formulaProperties": [
                {
                    "kind": "KOTLIN",
                    "label": "是否叶子节点",
                    "nullable": false,
                    "expression": "children.isEmpty()",
                    "kotlinType": "Boolean",
                    "dependencies": [
                        "children"
                    ],
                    "propertyCode": "leafFlag"
                }
            ],
            "sourceContributorId": "system-audit-model",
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
        "id": -700264,
        "label": "地区名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 2,
        "required": false,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:01:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700266,
        "label": "地区类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 4,
        "required": true,
        "db_column": "type",
        "dict_code": null,
        "field_code": "type",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:01:00",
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
        "id": -800224,
        "label": "是否叶子节点",
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 1,
        "query_code": "leafFlag",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:01:00"
    },
    {
        "id": -800225,
        "label": "地区名称",
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 2,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:01:00"
    },
    {
        "id": -800226,
        "label": "上级地区编号",
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 3,
        "query_code": "parentId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:01:00"
    },
    {
        "id": -800227,
        "label": "地区类型",
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 4,
        "query_code": "type",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:01:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query_condition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query_condition, $code_studio_baseline$
[
    {
        "id": -900222,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800227,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900223,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800226,
        "field_code": "parentId",
        "param_name": "parentId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900224,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800225,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900225,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800224,
        "field_code": "leafFlag",
        "param_name": "leafFlag",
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
        "id": -20260818185501,
        "label": "上级地区",
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 1,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-18T18:55:00",
        "join_column": "parent_id",
        "update_time": null,
        "form_visible": true,
        "list_visible": true,
        "relation_code": "parent",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5022,
        "update_writable": true,
        "dissociate_action": "SET_NULL",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -20260818185502,
        "label": "下级地区",
        "creator": null,
        "updater": null,
        "model_id": -5022,
        "order_no": 2,
        "required": true,
        "mapped_by": "parent",
        "join_table": null,
        "create_time": "2026-08-18T18:55:00",
        "join_column": null,
        "update_time": null,
        "form_visible": false,
        "list_visible": true,
        "relation_code": "children",
        "relation_type": "ONE_TO_MANY",
        "create_writable": true,
        "target_model_id": -5022,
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
        "id": -202608202131002,
        "kind": "STRUCTURE",
        "name": "地区变更父节点命令",
        "fields": [
            {
                "name": "nodeId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "nodeId",
                "description": "节点编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "parentId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "parentId",
                "description": "上级节点编号",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "areaChangeParentCommand",
        "class_name": "AreaChangeParentCommand",
        "feature_id": -202608221200013,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:31:00",
        "description": "地区树节点变更父节点命令。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202131001,
        "kind": "STRUCTURE",
        "name": "地区移动命令",
        "fields": [
            {
                "name": "sourceId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "sourceId",
                "description": "来源编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "targetId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "targetId",
                "description": "目标编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "dropType",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "dropType",
                "description": "放置类型",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "areaMoveCommand",
        "class_name": "AreaMoveCommand",
        "feature_id": -202608221200013,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:31:00",
        "description": "地区树节点拖拽移动命令。",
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
