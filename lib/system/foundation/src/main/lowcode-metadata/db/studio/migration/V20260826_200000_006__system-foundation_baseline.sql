INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700009,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:12:10",
        "display_name": "系统基础",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700009,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "dictionaryTypes": [
                    "common_status",
                    "date_interval",
                    "terminal"
                ],
                "menuPathPrefixes": [
                    "/infra/config",
                    "/system/dict",
                    "/system/post"
                ],
                "dictionaryTypePrefixes": [
                    "infra_boolean_",
                    "infra_config_"
                ]
            },
            "description": "字典和平台基础数据。",
            "scanPackage": "site.addzero.biz.system",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero.biz",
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
        "id": -202608221200011,
        "name": "post",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200008,
        "library_id": -202608211700009,
        "create_time": "2026-08-22T12:00:00",
        "description": null,
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "system.post"
    },
    {
        "id": -202608221200010,
        "name": "dict",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200008,
        "library_id": -202608211700009,
        "create_time": "2026-08-22T12:00:00",
        "description": null,
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "system.dict"
    },
    {
        "id": -202608221200009,
        "name": "config",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200008,
        "library_id": -202608211700009,
        "create_time": "2026-08-22T12:00:00",
        "description": null,
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "system.config"
    },
    {
        "id": -202608221200008,
        "name": "系统基础",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700009,
        "create_time": "2026-08-22T12:00:00",
        "description": "字典、系统配置和岗位基础数据。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "system"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5039,
        "name": "系统岗位",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "Post",
        "feature_id": -202608221200011,
        "model_code": "post",
        "model_type": "ENTITY",
        "table_name": "system_post",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-20T14:01:00",
        "route_config": {
            "path": "/system/post",
            "tree": null,
            "excel": {
                "fileName": "post.xls",
                "sheetName": "data",
                "customExport": true,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "code",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "编码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "name",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "sort",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "顺序。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "status",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "状态（0: 关闭, 1: 开启）。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "code",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "编码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "name",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "sort",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "顺序。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "remark",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "备注。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "status",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "状态（0: 关闭, 1: 开启）。",
                        "arrayItemType": null,
                        "dictionaryCode": "common_status"
                    }
                ],
                "importEnabled": true,
                "templateFileName": "Post导入模板.xls",
                "templateSheetName": "data"
            },
            "className": "Post",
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
                    "description": "编码。",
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
                    "description": "名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "remark",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "备注。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "sort",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "顺序。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "状态（0: 关闭, 1: 开启）。",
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
            "description": "系统岗位。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "编码。",
                    "propertyName": "code",
                    "parameterName": "code",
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
                    "description": "名称。",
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
                    "description": "备注。",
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
                    "description": "顺序。",
                    "propertyName": "sort",
                    "parameterName": "sort",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "状态（0: 关闭, 1: 开启）。",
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
            "sourceContributorId": "system-audit-model",
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5025,
        "name": "字典类型",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "DictType",
        "feature_id": -202608221200010,
        "model_code": "dictType",
        "model_type": "ENTITY",
        "table_name": "system_dict_type",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:01",
        "route_config": {
            "path": "/system/dict-type",
            "tree": null,
            "excel": null,
            "className": "DictType",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "enumOutputMode",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "enumOutputPackage",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "enumTargetModule",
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
                    "name": "ownerPackage",
                    "type": "string",
                    "format": null,
                    "required": false,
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
                    "dictionaryCode": null
                },
                {
                    "name": "type",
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
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
                "CREATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION",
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
        "id": -5024,
        "name": "字典数据",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "DictData",
        "feature_id": -202608221200010,
        "model_code": "dictData",
        "model_type": "ENTITY",
        "table_name": "system_dict_data",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:01",
        "route_config": {
            "path": "/system/dict-data",
            "tree": null,
            "excel": null,
            "className": "DictData",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "colorType",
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
                    "name": "cssClass",
                    "type": "string",
                    "format": null,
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
                    "name": "dictType",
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
                    "name": "label",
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
                    "name": "sort",
                    "type": "integer",
                    "format": "int32",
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
                    "name": "value",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": null,
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
                "CREATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION",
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
        "id": -5023,
        "name": "系统配置",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "SystemConfig",
        "feature_id": -202608221200009,
        "model_code": "systemConfig",
        "model_type": "ENTITY",
        "table_name": "infra_config",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:02:00",
        "route_config": {
            "path": "/infra/config",
            "tree": null,
            "excel": null,
            "className": "SystemConfig",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "category",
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
                    "name": "key",
                    "type": "string",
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
                    "name": "type",
                    "type": "integer",
                    "format": "int32",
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
                },
                {
                    "name": "value",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "visible",
                    "type": "boolean",
                    "format": null,
                    "required": true,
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
                    "propertyName": "category",
                    "parameterName": "category",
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
                    "propertyName": "key",
                    "parameterName": "key",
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
                    "propertyName": "value",
                    "parameterName": "value",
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
                    "propertyName": "visible",
                    "parameterName": "visible",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "customOperations": [
                {
                    "name": "按键读取配置值",
                    "path": "/infra/config/get-value-by-key",
                    "method": "GET",
                    "parameters": [
                        {
                            "name": "key",
                            "schema": {
                                "type": "string"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "配置键。"
                        }
                    ],
                    "description": "读取指定配置键对应的全部配置值。",
                    "responseBody": {
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "string"
                            }
                        },
                        "description": "配置值列表。"
                    },
                    "operationCode": "getValueByKey",
                    "implementation": "EXISTING_REST"
                }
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
        "id": -700098,
        "label": "编码",
        "remark": "编码。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 1,
        "required": true,
        "db_column": "code",
        "dict_code": null,
        "field_code": "code",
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
        "id": -700099,
        "label": "名称",
        "remark": "名称。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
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
        "id": -700100,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 3,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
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
        "id": -700101,
        "label": "顺序",
        "remark": "顺序。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 4,
        "required": false,
        "db_column": "sort",
        "dict_code": null,
        "field_code": "sort",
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
        "id": -700102,
        "label": "状态（0: 关闭, 1: 开启）",
        "remark": "状态（0: 关闭, 1: 开启）。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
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
        "id": -700239,
        "label": "枚举输出模式",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 2,
        "required": false,
        "db_column": "enum_output_mode",
        "dict_code": null,
        "field_code": "enumOutputMode",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700240,
        "label": "枚举输出包名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 3,
        "required": false,
        "db_column": "enum_output_package",
        "dict_code": null,
        "field_code": "enumOutputPackage",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700241,
        "label": "枚举目标模块",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 4,
        "required": false,
        "db_column": "enum_target_module",
        "dict_code": null,
        "field_code": "enumTargetModule",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700242,
        "label": "字典名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 5,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700243,
        "label": "归属包名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 6,
        "required": false,
        "db_column": "owner_package",
        "dict_code": null,
        "field_code": "ownerPackage",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700244,
        "label": "备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 7,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700245,
        "label": "状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 8,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700246,
        "label": "字典类型编码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5025,
        "order_no": 9,
        "required": true,
        "db_column": "type",
        "dict_code": null,
        "field_code": "type",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700247,
        "label": "颜色类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
        "order_no": 1,
        "required": false,
        "db_column": "color_type",
        "dict_code": null,
        "field_code": "colorType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700248,
        "label": "CSS 类名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
        "order_no": 2,
        "required": false,
        "db_column": "css_class",
        "dict_code": null,
        "field_code": "cssClass",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700250,
        "label": "字典类型编码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
        "order_no": 4,
        "required": true,
        "db_column": "dict_type",
        "dict_code": null,
        "field_code": "dictType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700251,
        "label": "字典标签",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
        "order_no": 5,
        "required": true,
        "db_column": "label",
        "dict_code": null,
        "field_code": "label",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700252,
        "label": "备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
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
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700253,
        "label": "显示顺序",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
        "order_no": 7,
        "required": false,
        "db_column": "sort",
        "dict_code": null,
        "field_code": "sort",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700254,
        "label": "状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
        "order_no": 8,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700255,
        "label": "字典值",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5024,
        "order_no": 9,
        "required": true,
        "db_column": "value",
        "dict_code": null,
        "field_code": "value",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700256,
        "label": "配置分类",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 1,
        "required": true,
        "db_column": "category",
        "dict_code": null,
        "field_code": "category",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700257,
        "label": "配置键",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 2,
        "required": true,
        "db_column": "config_key",
        "dict_code": null,
        "field_code": "key",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700258,
        "label": "配置名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 3,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700259,
        "label": "备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5023,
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
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700260,
        "label": "配置类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 5,
        "required": true,
        "db_column": "type",
        "dict_code": null,
        "field_code": "type",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700262,
        "label": "是否可见",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 7,
        "required": true,
        "db_column": "visible",
        "dict_code": null,
        "field_code": "visible",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700261,
        "label": "配置值",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 90,
        "required": true,
        "db_column": "value",
        "dict_code": null,
        "field_code": "value",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:02:00",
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
        "id": -800094,
        "label": "编码。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 1,
        "query_code": "code",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800095,
        "label": "名称。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 2,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800096,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 3,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800097,
        "label": "顺序。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 4,
        "query_code": "sort",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800098,
        "label": "状态（0: 关闭, 1: 开启）。",
        "creator": null,
        "updater": null,
        "model_id": -5039,
        "order_no": 5,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800217,
        "label": "配置分类",
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 1,
        "query_code": "category",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:02:00"
    },
    {
        "id": -800218,
        "label": "配置键",
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 2,
        "query_code": "key",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:02:00"
    },
    {
        "id": -800219,
        "label": "配置名称",
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 3,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:02:00"
    },
    {
        "id": -800220,
        "label": "备注",
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 4,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:02:00"
    },
    {
        "id": -800221,
        "label": "配置类型",
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 5,
        "query_code": "type",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:02:00"
    },
    {
        "id": -800222,
        "label": "配置值",
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 6,
        "query_code": "value",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:02:00"
    },
    {
        "id": -800223,
        "label": "是否可见",
        "creator": null,
        "updater": null,
        "model_id": -5023,
        "order_no": 7,
        "query_code": "visible",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:02:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query_condition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query_condition, $code_studio_baseline$
[
    {
        "id": -900215,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800223,
        "field_code": "visible",
        "param_name": "visible",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900216,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800222,
        "field_code": "value",
        "param_name": "value",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900217,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800221,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900218,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800220,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900219,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800219,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900220,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800218,
        "field_code": "key",
        "param_name": "key",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900221,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800217,
        "field_code": "category",
        "param_name": "category",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900094,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800098,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900095,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800097,
        "field_code": "sort",
        "param_name": "sort",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900096,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800096,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900097,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800095,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900098,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800094,
        "field_code": "code",
        "param_name": "code",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_group
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_group, $code_studio_baseline$
[
    {
        "id": -202608201225001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200008,
        "group_code": "foundationConstants",
        "create_time": "2026-08-20T12:25:00",
        "description": "系统基础数据功能使用的业务常量。",
        "object_name": "FoundationConstants",
        "update_time": "2026-08-20T12:25:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201226001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "INT",
        "create_time": "2026-08-20T12:25:00",
        "description": "已启用的基础数据状态。",
        "update_time": "2026-08-20T12:25:00",
        "constant_name": "ENABLED_STATUS",
        "constant_value": "1",
        "constant_group_id": -202608201225001
    },
    {
        "id": -202608201226002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:25:00",
        "description": "通用状态字典编码。",
        "update_time": "2026-08-20T12:25:00",
        "constant_name": "COMMON_STATUS_DICTIONARY_CODE",
        "constant_value": "common_status",
        "constant_group_id": -202608201225001
    },
    {
        "id": -202608201226003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:25:00",
        "description": "字典枚举默认源码输出模式。",
        "update_time": "2026-08-20T12:25:00",
        "constant_name": "DEFAULT_ENUM_OUTPUT_MODE",
        "constant_value": "source",
        "constant_group_id": -202608201225001
    },
    {
        "id": -202608201226004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:25:00",
        "description": "字典枚举默认输出包名。",
        "update_time": "2026-08-20T12:25:00",
        "constant_name": "DEFAULT_ENUM_OUTPUT_PACKAGE",
        "constant_value": "site.addzero.generated",
        "constant_group_id": -202608201225001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608202134006,
        "kind": "STRUCTURE",
        "name": "岗位导出查询",
        "fields": [
            {
                "name": "code",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "code",
                "description": "编码",
                "nullability": "NULLABLE"
            },
            {
                "name": "name",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "name",
                "description": "名称",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "sourcePath": "status",
                "description": "状态",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "postExportQuery",
        "class_name": "PostExportQuery",
        "feature_id": -202608221200011,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:34:00",
        "description": "岗位 Excel 导出的条件查询。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202134005,
        "kind": "STRUCTURE",
        "name": "基础数据分页参数",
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
        "dto_code": "foundationPageRequest",
        "class_name": "PageRequest",
        "feature_id": -202608221200008,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:34:00",
        "description": "基础数据路由解析后的分页参数。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202134004,
        "kind": "STRUCTURE",
        "name": "字典枚举目标模块选项",
        "fields": [
            {
                "name": "value",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "value",
                "description": "值",
                "nullability": "NON_NULL"
            },
            {
                "name": "label",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "label",
                "description": "注释",
                "nullability": "NON_NULL"
            },
            {
                "name": "ownerPackage",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "ownerPackage",
                "description": "归属包名",
                "nullability": "NON_NULL"
            },
            {
                "name": "ownerPackages",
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
                "sourcePath": "ownerPackages",
                "description": "归属包名集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "outputMode",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "outputMode",
                "description": "输出模式",
                "nullability": "NON_NULL"
            },
            {
                "name": "outputPackage",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "outputPackage",
                "description": "输出包名",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "dictJdbc2EnumTargetModuleOption",
        "class_name": "DictJdbc2EnumTargetModuleOption",
        "feature_id": -202608221200008,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:34:00",
        "description": "jdbc2enum 目标模块及其包名输出设置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202134003,
        "kind": "STRUCTURE",
        "name": "字典枚举生成选项",
        "fields": [
            {
                "name": "targetModules",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.generated.dto.DictJdbc2EnumTargetModuleOption"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "sourcePath": "targetModules",
                "description": "目标模块集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "ownerPackages",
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
                "sourcePath": "ownerPackages",
                "description": "归属包名集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "outputPackages",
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
                "sourcePath": "outputPackages",
                "description": "输出包名集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "defaultOutputMode",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "defaultOutputMode",
                "description": "默认输出模式",
                "nullability": "NON_NULL"
            },
            {
                "name": "defaultOutputPackage",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "defaultOutputPackage",
                "description": "默认输出包名",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "dictJdbc2EnumOptions",
        "class_name": "DictJdbc2EnumOptions",
        "feature_id": -202608221200008,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:34:00",
        "description": "jdbc2enum 可选模块、包名和默认输出设置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202134002,
        "kind": "STRUCTURE",
        "name": "字典类型分页查询",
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
            },
            {
                "name": "keyword",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "keyword",
                "description": "关键词",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "sourcePath": "status",
                "description": "状态",
                "nullability": "NULLABLE"
            },
            {
                "name": "dictType",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "dictType",
                "description": "字典类型",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "dictTypePageQuery",
        "class_name": "DictTypePageQuery",
        "feature_id": -202608221200008,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:34:00",
        "description": "字典类型分页和条件查询参数。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202134001,
        "kind": "STRUCTURE",
        "name": "字典数据分页查询",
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
            },
            {
                "name": "keyword",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "keyword",
                "description": "关键词",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "sourcePath": "status",
                "description": "状态",
                "nullability": "NULLABLE"
            },
            {
                "name": "dictType",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "dictType",
                "description": "字典类型",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "dictDataPageQuery",
        "class_name": "DictDataPageQuery",
        "feature_id": -202608221200008,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:34:00",
        "description": "字典数据分页和条件查询参数。",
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
