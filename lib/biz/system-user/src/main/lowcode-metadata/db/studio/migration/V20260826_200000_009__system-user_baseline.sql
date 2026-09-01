INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700016,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:13:30",
        "display_name": "用户权限",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700016,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "dictionaryTypes": [
                    "user_type"
                ],
                "menuPathPrefixes": [
                    "/system/dept",
                    "/system/menu",
                    "/system/role",
                    "/system/user"
                ],
                "dictionaryTypePrefixes": [
                    "system_data_",
                    "system_menu_",
                    "system_role_",
                    "system_user_"
                ]
            },
            "description": "用户、部门、角色和菜单。",
            "scanPackage": "site.addzero.biz.system.user",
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
        "id": -202608221200001,
        "name": "用户权限",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700016,
        "create_time": "2026-08-22T12:00:00",
        "description": "用户、部门、角色和菜单。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "user"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5048,
        "name": "用户",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "SystemUser",
        "feature_id": -202608221200001,
        "model_code": "systemUser",
        "model_type": "ENTITY",
        "table_name": "system_users",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:10:00",
        "route_config": {
            "path": "/system/user",
            "tree": null,
            "excel": {
                "fileName": "用户数据.xls",
                "sheetName": "数据",
                "customExport": true,
                "customImport": true,
                "exportColumns": [
                    {
                        "name": "username",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "账号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "realname",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "姓名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "mobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "sex",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "性别。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "idCard",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "身份证号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "workNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "工号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "entryDate",
                        "type": "string",
                        "format": "date",
                        "required": false,
                        "description": "入职日期。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "nation",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "民族。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "nativePlace",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "籍贯。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "address",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "现住址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "status",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "用户状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "departmentNames",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "所属部门。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "roleNames",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "人员角色。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "createTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "创建时间。",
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
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "username",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "realname",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "mobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "sex",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": "system_user_sex"
                    },
                    {
                        "name": "idCard",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "workNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "entryDate",
                        "type": "string",
                        "format": "date",
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "nation",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "nativePlace",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": null,
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "detailAddress",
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
                    }
                ],
                "importEnabled": true,
                "templateFileName": "用户导入模板.xls",
                "templateSheetName": "用户列表"
            },
            "className": "SystemUser",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "currentArea.*",
                "currentAreaId",
                "deptIds",
                "depts.*",
                "postIds",
                "posts.*",
                "roleIds",
                "roles.*",
                "deptName"
            ],
            "properties": [
                {
                    "name": "avatar",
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
                    "name": "currentArea",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "currentAreaId",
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
                    "description": null,
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "depts",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "detailAddress",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "email",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "entryDate",
                    "type": "string",
                    "format": "date",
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
                    "name": "idCard",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "loginDate",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "loginIp",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "mobile",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "nation",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "nativePlace",
                    "type": "string",
                    "format": null,
                    "required": false,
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
                    "name": "password",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "postIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "posts",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "realname",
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
                    "name": "roleIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "roles",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "sex",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": "system_user_sex"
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
                    "name": "tenantId",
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
                    "name": "userType",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "username",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "workNo",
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
                    "propertyName": "avatar",
                    "parameterName": "avatar",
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
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "currentAreaId",
                    "parameterName": "currentAreaId",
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
                    "propertyName": "detailAddress",
                    "parameterName": "detailAddress",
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
                    "propertyName": "email",
                    "parameterName": "email",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "entryDate",
                    "parameterName": "entryDate",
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
                    "propertyName": "idCard",
                    "parameterName": "idCard",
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
                    "propertyName": "loginDate",
                    "parameterName": "loginDate",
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
                    "propertyName": "loginIp",
                    "parameterName": "loginIp",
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
                    "propertyName": "mobile",
                    "parameterName": "mobile",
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
                    "propertyName": "nation",
                    "parameterName": "nation",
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
                    "propertyName": "nativePlace",
                    "parameterName": "nativePlace",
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
                    "propertyName": "nickname",
                    "parameterName": "nickname",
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
                    "propertyName": "realname",
                    "parameterName": "realname",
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
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "sex",
                    "parameterName": "sex",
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
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "userType",
                    "parameterName": "userType",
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
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "workNo",
                    "parameterName": "workNo",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "password"
            ],
            "enabledOperations": [
                "DELETE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION"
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
                    "label": "部门名称",
                    "nullable": false,
                    "expression": "depts.mapNotNull(SystemDept::name).joinToString()",
                    "kotlinType": "String",
                    "description": "用户所属部门名称，多个部门以逗号分隔。",
                    "dependencies": [
                        "depts.name"
                    ],
                    "propertyCode": "deptName"
                }
            ],
            "sourceContributorId": "system-audit-model",
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5047,
        "name": "角色",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "SystemRole",
        "feature_id": -202608221200001,
        "model_code": "systemRole",
        "model_type": "ENTITY",
        "table_name": "system_role",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:10:00",
        "route_config": {
            "path": "/system/role",
            "tree": null,
            "excel": {
                "fileName": "role.xls",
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
                        "name": "sort",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "顺序。",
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
                        "name": "status",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "状态（0: 关闭, 1: 开启）。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "type",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "角色类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "dataScope",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "数据范围。",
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
                        "name": "sort",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "顺序。",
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
                        "name": "status",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "状态（0: 关闭, 1: 开启）。",
                        "arrayItemType": null,
                        "dictionaryCode": "common_status"
                    },
                    {
                        "name": "type",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "角色类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "dataScope",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "数据范围。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "Role导入模板.xls",
                "templateSheetName": "data"
            },
            "className": "SystemRole",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "menuIds"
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
                    "name": "dataScope",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "数据范围。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "dataScopeDeptIds",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "数据范围部门编号集合。",
                    "arrayItemType": "integer",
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
                    "required": true,
                    "description": "菜单编号集合。",
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "menus",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "角色绑定菜单。",
                    "arrayItemType": "object",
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
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "租户编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "type",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "角色类型。",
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
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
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
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "数据范围。",
                    "propertyName": "dataScope",
                    "parameterName": "dataScope",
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
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "角色类型。",
                    "propertyName": "type",
                    "parameterName": "type",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
                "GET",
                "LIST_BY_CONDITION",
                "SIMPLE_LIST"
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
        "id": -5046,
        "name": "菜单",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "SystemMenu",
        "feature_id": -202608221200001,
        "model_code": "systemMenu",
        "model_type": "ENTITY",
        "table_name": "system_menu",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:10:00",
        "route_config": {
            "path": "/system/menu",
            "tree": null,
            "excel": null,
            "className": "SystemMenu",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "parentId"
            ],
            "properties": [
                {
                    "name": "alwaysShow",
                    "type": "boolean",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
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
                    "name": "component",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "componentName",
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
                    "name": "icon",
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
                    "name": "keepAlive",
                    "type": "boolean",
                    "format": null,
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
                    "name": "path",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": null,
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "permission",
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
                    "name": "visible",
                    "type": "boolean",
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
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "alwaysShow",
                    "parameterName": "alwaysShow",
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
                    "propertyName": "component",
                    "parameterName": "component",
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
                    "propertyName": "componentName",
                    "parameterName": "componentName",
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
                    "propertyName": "icon",
                    "parameterName": "icon",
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
                    "propertyName": "keepAlive",
                    "parameterName": "keepAlive",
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
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": null,
                    "propertyName": "path",
                    "parameterName": "path",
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
                    "propertyName": "permission",
                    "parameterName": "permission",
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
                    "description": null,
                    "propertyName": "status",
                    "parameterName": "status",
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
            "sourceContributorId": "system-audit-model",
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5045,
        "name": "部门",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 5,
        "class_name": "SystemDept",
        "feature_id": -202608221200001,
        "model_code": "systemDept",
        "model_type": "ENTITY",
        "table_name": "system_dept",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:10:00",
        "route_config": {
            "path": "/system/dept",
            "tree": null,
            "excel": null,
            "className": "SystemDept",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "parentId",
                "personInCharge.id",
                "personInCharge.nickname",
                "personInCharge.realname",
                "personInCharge.username"
            ],
            "properties": [
                {
                    "name": "children",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "子部门列表。",
                    "arrayItemType": "object",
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
                    "name": "email",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "联系邮箱。",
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
                    "name": "leafFlag",
                    "type": "boolean",
                    "format": null,
                    "required": true,
                    "description": "是否为叶子部门。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "部门名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "parent",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "上级部门。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "parentId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "上级部门编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "personInCharge",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "部门负责人。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "personInChargeId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "部门负责人编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "phone",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "联系电话。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "sort",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "显示顺序。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "common_status"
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
                    "description": "联系邮箱。",
                    "propertyName": "email",
                    "parameterName": "email",
                    "endParameterName": null
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "是否为叶子部门。",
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
                    "description": "部门名称。",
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
                    "description": "上级部门编号。",
                    "propertyName": "parentId",
                    "parameterName": "parentId",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "部门负责人编号。",
                    "propertyName": "personInChargeId",
                    "parameterName": "personInChargeId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "联系电话。",
                    "propertyName": "phone",
                    "parameterName": "phone",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "显示顺序。",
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
                    "description": "状态。",
                    "propertyName": "status",
                    "parameterName": "status",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "personInCharge.password"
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
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "sourceContributorId": "system-audit-model",
            "inheritedProperties": [
            ],
            "inheritedRelationCodes": [
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_field
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_field, $code_studio_baseline$
[
    {
        "id": -700001,
        "label": "用户头像",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 1,
        "required": false,
        "db_column": "avatar",
        "dict_code": null,
        "field_code": "avatar",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700003,
        "label": "详细地址",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 3,
        "required": false,
        "db_column": "detail_address",
        "dict_code": null,
        "field_code": "detailAddress",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700004,
        "label": "电子邮箱",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 4,
        "required": false,
        "db_column": "email",
        "dict_code": null,
        "field_code": "email",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700005,
        "label": "入职日期",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 5,
        "required": false,
        "db_column": "entry_date",
        "dict_code": null,
        "field_code": "entryDate",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDate",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700006,
        "label": "身份证号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 6,
        "required": false,
        "db_column": "id_card",
        "dict_code": null,
        "field_code": "idCard",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700007,
        "label": "最后登录时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 7,
        "required": false,
        "db_column": "login_date",
        "dict_code": null,
        "field_code": "loginDate",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700008,
        "label": "最后登录 IP",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 8,
        "required": false,
        "db_column": "login_ip",
        "dict_code": null,
        "field_code": "loginIp",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700009,
        "label": "手机号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 9,
        "required": false,
        "db_column": "mobile",
        "dict_code": null,
        "field_code": "mobile",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700010,
        "label": "民族",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 10,
        "required": false,
        "db_column": "nation",
        "dict_code": null,
        "field_code": "nation",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700011,
        "label": "籍贯",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 11,
        "required": false,
        "db_column": "native_place",
        "dict_code": null,
        "field_code": "nativePlace",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700012,
        "label": "用户昵称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 12,
        "required": false,
        "db_column": "nickname",
        "dict_code": null,
        "field_code": "nickname",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700013,
        "label": "密码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 13,
        "required": false,
        "db_column": "password",
        "dict_code": null,
        "field_code": "password",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700014,
        "label": "真实姓名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 14,
        "required": false,
        "db_column": "realname",
        "dict_code": null,
        "field_code": "realname",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700015,
        "label": "备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 15,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700016,
        "label": "性别",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 16,
        "required": false,
        "db_column": "sex",
        "dict_code": "system_user_sex",
        "field_code": "sex",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700017,
        "label": "用户状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 17,
        "required": true,
        "db_column": "status",
        "dict_code": "common_status",
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700018,
        "label": "租户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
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
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700019,
        "label": "用户类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 19,
        "required": true,
        "db_column": "user_type",
        "dict_code": null,
        "field_code": "userType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700020,
        "label": "用户账号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 20,
        "required": true,
        "db_column": "username",
        "dict_code": null,
        "field_code": "username",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700021,
        "label": "工号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 21,
        "required": false,
        "db_column": "work_no",
        "dict_code": null,
        "field_code": "workNo",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700022,
        "label": "编码",
        "remark": "编码。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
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
        "id": -700023,
        "label": "数据范围",
        "remark": "数据范围。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 2,
        "required": false,
        "db_column": "data_scope",
        "dict_code": null,
        "field_code": "dataScope",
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
        "id": -700024,
        "label": "名称",
        "remark": "名称。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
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
        "id": -700025,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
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
        "id": -2026081400023,
        "label": "数据范围部门编号集合。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 5,
        "required": false,
        "db_column": "data_scope_dept_ids",
        "dict_code": null,
        "field_code": "dataScopeDeptIds",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "Set<Long>",
        "natural_key": false,
        "update_time": "2026-08-14T09:10:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700026,
        "label": "顺序",
        "remark": "顺序。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 5,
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
        "id": -700027,
        "label": "状态（0: 关闭, 1: 开启）",
        "remark": "状态（0: 关闭, 1: 开启）。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 6,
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
        "id": -700028,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 7,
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
        "id": -700029,
        "label": "角色类型",
        "remark": "角色类型。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 8,
        "required": false,
        "db_column": "type",
        "dict_code": null,
        "field_code": "type",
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
        "id": -700030,
        "label": "始终显示",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 1,
        "required": false,
        "db_column": "always_show",
        "dict_code": null,
        "field_code": "alwaysShow",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700031,
        "label": "前端组件路径",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 2,
        "required": false,
        "db_column": "component",
        "dict_code": null,
        "field_code": "component",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700032,
        "label": "组件名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 3,
        "required": false,
        "db_column": "component_name",
        "dict_code": null,
        "field_code": "componentName",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700033,
        "label": "菜单图标",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 4,
        "required": false,
        "db_column": "icon",
        "dict_code": null,
        "field_code": "icon",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700034,
        "label": "是否缓存",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 5,
        "required": false,
        "db_column": "keep_alive",
        "dict_code": null,
        "field_code": "keepAlive",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700035,
        "label": "菜单名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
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
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700037,
        "label": "路由路径",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 8,
        "required": false,
        "db_column": "path",
        "dict_code": null,
        "field_code": "path",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700038,
        "label": "权限标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 9,
        "required": false,
        "db_column": "permission",
        "dict_code": null,
        "field_code": "permission",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700039,
        "label": "显示顺序",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 10,
        "required": true,
        "db_column": "sort",
        "dict_code": null,
        "field_code": "sort",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700040,
        "label": "菜单状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 11,
        "required": true,
        "db_column": "status",
        "dict_code": "common_status",
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700041,
        "label": "菜单类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 12,
        "required": true,
        "db_column": "type",
        "dict_code": null,
        "field_code": "type",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700042,
        "label": "是否可见",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 13,
        "required": false,
        "db_column": "visible",
        "dict_code": null,
        "field_code": "visible",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-25T12:10:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700043,
        "label": "联系邮箱",
        "remark": "联系邮箱。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 1,
        "required": false,
        "db_column": "email",
        "dict_code": null,
        "field_code": "email",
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
        "id": -700044,
        "label": "是否为叶子部门",
        "remark": "是否为叶子部门。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 2,
        "required": true,
        "db_column": "leaf_flag",
        "dict_code": null,
        "field_code": "leafFlag",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Boolean",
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
        "id": -700045,
        "label": "部门名称",
        "remark": "部门名称。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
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
        "id": -700048,
        "label": "联系电话",
        "remark": "联系电话。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 6,
        "required": false,
        "db_column": "phone",
        "dict_code": null,
        "field_code": "phone",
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
        "id": -700049,
        "label": "显示顺序",
        "remark": "显示顺序。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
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
        "id": -700050,
        "label": "状态",
        "remark": "状态。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 8,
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
        "id": -700051,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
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
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query, $code_studio_baseline$
[
    {
        "id": -800001,
        "label": "用户头像",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 1,
        "query_code": "avatar",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800002,
        "label": "当前地区编号",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 2,
        "query_code": "currentAreaId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800003,
        "label": "详细地址",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 3,
        "query_code": "detailAddress",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800004,
        "label": "电子邮箱",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 4,
        "query_code": "email",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800005,
        "label": "入职日期",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 5,
        "query_code": "entryDate",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800006,
        "label": "身份证号",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 6,
        "query_code": "idCard",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800007,
        "label": "最后登录时间",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 7,
        "query_code": "loginDate",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800008,
        "label": "最后登录 IP",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 8,
        "query_code": "loginIp",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800009,
        "label": "手机号",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 9,
        "query_code": "mobile",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800010,
        "label": "民族",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 10,
        "query_code": "nation",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800011,
        "label": "籍贯",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 11,
        "query_code": "nativePlace",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800012,
        "label": "用户昵称",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 12,
        "query_code": "nickname",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800013,
        "label": "真实姓名",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 13,
        "query_code": "realname",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800014,
        "label": "备注",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 14,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800015,
        "label": "性别",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 15,
        "query_code": "sex",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800016,
        "label": "用户状态",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 16,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800017,
        "label": "用户类型",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 17,
        "query_code": "userType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800018,
        "label": "用户账号",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 18,
        "query_code": "username",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800019,
        "label": "工号",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 19,
        "query_code": "workNo",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800020,
        "label": "编码。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 1,
        "query_code": "code",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800021,
        "label": "数据范围。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 2,
        "query_code": "dataScope",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800022,
        "label": "名称。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 3,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800023,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 4,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800024,
        "label": "顺序。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 5,
        "query_code": "sort",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800025,
        "label": "状态（0: 关闭, 1: 开启）。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 6,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800026,
        "label": "角色类型。",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 7,
        "query_code": "type",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800027,
        "label": "始终显示",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 1,
        "query_code": "alwaysShow",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800028,
        "label": "前端组件路径",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 2,
        "query_code": "component",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800029,
        "label": "组件名称",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 3,
        "query_code": "componentName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800030,
        "label": "菜单图标",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 4,
        "query_code": "icon",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800031,
        "label": "是否缓存",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 5,
        "query_code": "keepAlive",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800032,
        "label": "菜单名称",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 6,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800033,
        "label": "上级菜单编号",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 7,
        "query_code": "parentId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800034,
        "label": "路由路径",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 8,
        "query_code": "path",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800035,
        "label": "权限标识",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 9,
        "query_code": "permission",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800036,
        "label": "显示顺序",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 10,
        "query_code": "sort",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800037,
        "label": "菜单状态",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 11,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800038,
        "label": "菜单类型",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 12,
        "query_code": "type",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800039,
        "label": "是否可见",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 13,
        "query_code": "visible",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-25T12:10:00"
    },
    {
        "id": -800040,
        "label": "联系邮箱。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 1,
        "query_code": "email",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800041,
        "label": "是否为叶子部门。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 2,
        "query_code": "leafFlag",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800042,
        "label": "部门名称。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 3,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800043,
        "label": "上级部门编号。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 4,
        "query_code": "parentId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800044,
        "label": "部门负责人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 5,
        "query_code": "personInChargeId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800045,
        "label": "联系电话。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 6,
        "query_code": "phone",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800046,
        "label": "显示顺序。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 7,
        "query_code": "sort",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800047,
        "label": "状态。",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 8,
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
        "id": -900040,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800047,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900041,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800046,
        "field_code": "sort",
        "param_name": "sort",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900042,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800045,
        "field_code": "phone",
        "param_name": "phone",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900043,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800044,
        "field_code": "personInChargeId",
        "param_name": "personInChargeId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900044,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800043,
        "field_code": "parentId",
        "param_name": "parentId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900045,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800042,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900046,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800041,
        "field_code": "leafFlag",
        "param_name": "leafFlag",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900047,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800040,
        "field_code": "email",
        "param_name": "email",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900027,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800039,
        "field_code": "visible",
        "param_name": "visible",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900028,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800038,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900029,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800037,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900030,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800036,
        "field_code": "sort",
        "param_name": "sort",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900031,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800035,
        "field_code": "permission",
        "param_name": "permission",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900032,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800034,
        "field_code": "path",
        "param_name": "path",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900033,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800033,
        "field_code": "parentId",
        "param_name": "parentId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900034,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800032,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900035,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800031,
        "field_code": "keepAlive",
        "param_name": "keepAlive",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900036,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800030,
        "field_code": "icon",
        "param_name": "icon",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900037,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800029,
        "field_code": "componentName",
        "param_name": "componentName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900038,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800028,
        "field_code": "component",
        "param_name": "component",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900039,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800027,
        "field_code": "alwaysShow",
        "param_name": "alwaysShow",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900020,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800026,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900021,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800025,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900022,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800024,
        "field_code": "sort",
        "param_name": "sort",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900023,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800023,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900024,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800022,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900025,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800021,
        "field_code": "dataScope",
        "param_name": "dataScope",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900026,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800020,
        "field_code": "code",
        "param_name": "code",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900001,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800019,
        "field_code": "workNo",
        "param_name": "workNo",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900002,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800018,
        "field_code": "username",
        "param_name": "username",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900003,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800017,
        "field_code": "userType",
        "param_name": "userType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900004,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800016,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900005,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800015,
        "field_code": "sex",
        "param_name": "sex",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900006,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800014,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900007,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800013,
        "field_code": "realname",
        "param_name": "realname",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900008,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800012,
        "field_code": "nickname",
        "param_name": "nickname",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900009,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800011,
        "field_code": "nativePlace",
        "param_name": "nativePlace",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900010,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800010,
        "field_code": "nation",
        "param_name": "nation",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900011,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800009,
        "field_code": "mobile",
        "param_name": "mobile",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900012,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800008,
        "field_code": "loginIp",
        "param_name": "loginIp",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900013,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800007,
        "field_code": "loginDate",
        "param_name": "loginDate",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900014,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800006,
        "field_code": "idCard",
        "param_name": "idCard",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900015,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800005,
        "field_code": "entryDate",
        "param_name": "entryDate",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900016,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800004,
        "field_code": "email",
        "param_name": "email",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900017,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800003,
        "field_code": "detailAddress",
        "param_name": "detailAddress",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900018,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800002,
        "field_code": "currentAreaId",
        "param_name": "currentAreaId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900019,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800001,
        "field_code": "avatar",
        "param_name": "avatar",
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
        "id": -2026081409101,
        "label": "所属部门",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": "system_user_dept",
        "create_time": "2026-08-14T09:10:00",
        "join_column": null,
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "depts",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5045,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "user_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "dept_id"
    },
    {
        "id": -2026081409102,
        "label": "当前地区",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T09:10:00",
        "join_column": "current_area_id",
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "currentArea",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5022,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081409103,
        "label": "所属角色",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 102,
        "required": false,
        "mapped_by": null,
        "join_table": "system_user_role",
        "create_time": "2026-08-14T09:10:00",
        "join_column": null,
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "roles",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5047,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "user_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "role_id"
    },
    {
        "id": -2026081409104,
        "label": "所属岗位",
        "creator": null,
        "updater": null,
        "model_id": -5048,
        "order_no": 103,
        "required": false,
        "mapped_by": null,
        "join_table": "system_user_post",
        "create_time": "2026-08-14T09:10:00",
        "join_column": null,
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "posts",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5039,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "user_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "post_id"
    },
    {
        "id": -2026081409105,
        "label": "角色菜单",
        "creator": null,
        "updater": null,
        "model_id": -5047,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": "role_menu_mapping",
        "create_time": "2026-08-14T09:10:00",
        "join_column": null,
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "menus",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5046,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "role_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "menu_id"
    },
    {
        "id": -2026081409106,
        "label": "上级菜单",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T09:10:00",
        "join_column": "parent_id",
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "parent",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5046,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081409107,
        "label": "下级菜单",
        "creator": null,
        "updater": null,
        "model_id": -5046,
        "order_no": 101,
        "required": false,
        "mapped_by": "parent",
        "join_table": null,
        "create_time": "2026-08-14T09:10:00",
        "join_column": null,
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "children",
        "relation_type": "ONE_TO_MANY",
        "create_writable": true,
        "target_model_id": -5046,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081409108,
        "label": "上级部门",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T09:10:00",
        "join_column": "parent_id",
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "parent",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5045,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081409109,
        "label": "下级部门",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 101,
        "required": false,
        "mapped_by": "parent",
        "join_table": null,
        "create_time": "2026-08-14T09:10:00",
        "join_column": null,
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "children",
        "relation_type": "ONE_TO_MANY",
        "create_writable": true,
        "target_model_id": -5045,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081409110,
        "label": "部门负责人",
        "creator": null,
        "updater": null,
        "model_id": -5045,
        "order_no": 102,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T09:10:00",
        "join_column": "leader_user_id",
        "update_time": "2026-08-25T12:10:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "personInCharge",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "SET_NULL",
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
        "id": -202608201227001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200001,
        "group_code": "userConstants",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户权限功能使用的业务常量。",
        "object_name": "UserConstants",
        "update_time": "2026-08-20T12:27:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201228001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "已启用的用户、角色或菜单状态。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ENABLED_STATUS",
        "constant_value": "1",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "系统管理员用户类型。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ADMIN_USER_TYPE",
        "constant_value": "2",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户密码最小字符数。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "MIN_PASSWORD_LENGTH",
        "constant_value": "4",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户密码最大字符数。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "MAX_PASSWORD_LENGTH",
        "constant_value": "16",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228005,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户昵称最大字符数。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "MAX_NICKNAME_LENGTH",
        "constant_value": "30",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228006,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 60,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "平台超级管理员角色编码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "SUPER_ADMIN_ROLE",
        "constant_value": "super_admin",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228007,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 70,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "当前通配权限编码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "WILDCARD_PERMISSION",
        "constant_value": "*:*",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228008,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 80,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "兼容旧数据的通配权限编码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "LEGACY_ALL_PERMISSION",
        "constant_value": "*:*:*",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228009,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 90,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "按钮类型菜单值。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "MENU_TYPE_BUTTON",
        "constant_value": "3",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228010,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 100,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "禁止删除的内置管理员账号。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "PROTECTED_ADMIN_USERNAME",
        "constant_value": "admin",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228011,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 110,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户注册开关配置键。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "REGISTER_ENABLED_CONFIG_KEY",
        "constant_value": "system.user.register-enabled",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228012,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 120,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户初始密码配置键。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_INITIAL_PASSWORD_KEY",
        "constant_value": "system.user.init-password",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228013,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 130,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户性别字典编码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_SEX_DICT",
        "constant_value": "system_user_sex",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228014,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 140,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "通用状态字典编码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "COMMON_STATUS_DICT",
        "constant_value": "common_status",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228015,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 150,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "登录用户被禁用时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "AUTH_LOGIN_USER_DISABLED",
        "constant_value": "1002000001",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228016,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 160,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "认证手机号不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "AUTH_MOBILE_NOT_EXISTS",
        "constant_value": "1002000007",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228017,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 170,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户账号已存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_USERNAME_EXISTS",
        "constant_value": "1002003000",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228018,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 180,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户手机号已存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_MOBILE_EXISTS",
        "constant_value": "1002003001",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228019,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 190,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户邮箱已存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_EMAIL_EXISTS",
        "constant_value": "1002003002",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228020,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 200,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_NOT_EXISTS",
        "constant_value": "1002003003",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228021,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 210,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入列表为空时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_IMPORT_LIST_IS_EMPTY",
        "constant_value": "1002003004",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228022,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 220,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户密码校验失败时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_PASSWORD_FAILED",
        "constant_value": "1002003005",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228023,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 230,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入初始密码缺失时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_IMPORT_INIT_PASSWORD",
        "constant_value": "1002003009",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228024,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 240,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户手机号不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_MOBILE_NOT_EXISTS",
        "constant_value": "1002003010",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228025,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 250,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户注册关闭时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USER_REGISTER_DISABLED",
        "constant_value": "1002003011",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228026,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 260,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "角色不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ROLE_NOT_EXISTS",
        "constant_value": "1002002000",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228027,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 270,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "角色仍关联菜单时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ROLE_HAS_MENU",
        "constant_value": "1002002003",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228028,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 280,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "角色仍关联用户时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ROLE_HAS_USER",
        "constant_value": "1002002004",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228029,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 290,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "修改超级管理员角色时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ROLE_SUPER_ADMIN_CANNOT_UPDATE",
        "constant_value": "1002002005",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228030,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 300,
        "value_type": "INT",
        "create_time": "2026-08-20T12:27:00",
        "description": "删除超级管理员角色时返回的业务错误码。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ROLE_SUPER_ADMIN_CANNOT_DELETE",
        "constant_value": "1002002006",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228031,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 310,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出账号列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "USERNAME_TITLE",
        "constant_value": "账号",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228032,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 320,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出姓名列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "REALNAME_TITLE",
        "constant_value": "姓名",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228033,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 330,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出联系方式列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "MOBILE_TITLE",
        "constant_value": "联系方式",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228034,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 340,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出性别列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "SEX_TITLE",
        "constant_value": "性别",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228035,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 350,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出身份证号列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ID_CARD_TITLE",
        "constant_value": "身份证号",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228036,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 360,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出工号列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "WORK_NO_TITLE",
        "constant_value": "工号",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228037,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 370,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出入职日期列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ENTRY_DATE_TITLE",
        "constant_value": "入职日期",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228038,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 380,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出民族列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "NATION_TITLE",
        "constant_value": "民族",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228039,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 390,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出籍贯列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "NATIVE_PLACE_TITLE",
        "constant_value": "籍贯",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228040,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 400,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出详细地址列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "DETAIL_ADDRESS_TITLE",
        "constant_value": "详细地址",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228041,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 410,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出状态列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "STATUS_TITLE",
        "constant_value": "启用状态",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228042,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 420,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出部门列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "DEPARTMENT_TITLE",
        "constant_value": "所属部门",
        "constant_group_id": -202608201227001
    },
    {
        "id": -202608201228043,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 430,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:27:00",
        "description": "用户导入导出角色列标题。",
        "update_time": "2026-08-20T12:27:00",
        "constant_name": "ROLE_TITLE",
        "constant_value": "人员角色",
        "constant_group_id": -202608201227001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608210030019,
        "kind": "STRUCTURE",
        "name": "规范化注册信息",
        "fields": [
            {
                "name": "username",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "用户账号",
                "nullability": "NON_NULL"
            },
            {
                "name": "nickname",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "昵称",
                "nullability": "NON_NULL"
            },
            {
                "name": "password",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "密码",
                "nullability": "NON_NULL"
            },
            {
                "name": "mobile",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "手机号",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "normalizedUserRegistration",
        "class_name": "NormalizedUserRegistration",
        "feature_id": -202608221200001,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "校验并规范化后的用户注册信息。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030018,
        "kind": "INPUT",
        "name": "部门修改父级输入",
        "fields": [
            {
                "name": "nodeId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "部门编号。"
                },
                "description": "部门编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "parentId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "父部门编号。"
                },
                "description": "父部门编号。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "departmentChangeParentInput",
        "class_name": "DepartmentChangeParentCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "部门修改父级输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030017,
        "kind": "INPUT",
        "name": "部门移动输入",
        "fields": [
            {
                "name": "sourceId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "源部门编号。"
                },
                "description": "源部门编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "targetId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "目标部门编号。"
                },
                "description": "目标部门编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "dropType",
                "schema": {
                    "type": "string",
                    "description": "放置方式。"
                },
                "description": "放置方式。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "departmentMoveInput",
        "class_name": "DepartmentMoveCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "部门树拖拽移动输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030016,
        "kind": "INPUT",
        "name": "用户分页查询",
        "fields": [
            {
                "name": "username",
                "schema": {
                    "type": "string",
                    "description": "用户账号。"
                },
                "description": "用户账号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "mobile",
                "schema": {
                    "type": "string",
                    "description": "手机号。"
                },
                "description": "手机号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "用户状态。"
                },
                "description": "用户状态。",
                "nullability": "NULLABLE"
            },
            {
                "name": "createTimeStart",
                "schema": {
                    "type": "string",
                    "format": "date-time",
                    "description": "创建时间起点。"
                },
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
                "description": "创建时间终点。",
                "nullability": "NULLABLE"
            },
            {
                "name": "deptId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "部门编号。"
                },
                "description": "部门编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "roleId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "角色编号。"
                },
                "description": "角色编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "pageNo",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "页码。"
                },
                "description": "页码。",
                "nullability": "NON_NULL"
            },
            {
                "name": "pageSize",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "每页数量。"
                },
                "description": "每页数量。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userPageQuery",
        "class_name": "UserPageQuery",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "用户分页查询条件。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030015,
        "kind": "INPUT",
        "name": "用户资料密码更新输入",
        "fields": [
            {
                "name": "oldPassword",
                "schema": {
                    "type": "string",
                    "description": "原密码。"
                },
                "description": "原密码。",
                "nullability": "NULLABLE"
            },
            {
                "name": "newPassword",
                "schema": {
                    "type": "string",
                    "description": "新密码。"
                },
                "description": "新密码。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userProfilePasswordInput",
        "class_name": "UserProfileUpdatePasswordCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "当前用户修改密码输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030014,
        "kind": "INPUT",
        "name": "用户资料更新输入",
        "fields": [
            {
                "name": "nickname",
                "schema": {
                    "type": "string",
                    "description": "用户昵称。"
                },
                "description": "用户昵称。",
                "nullability": "NULLABLE"
            },
            {
                "name": "email",
                "schema": {
                    "type": "string",
                    "description": "邮箱。"
                },
                "description": "邮箱。",
                "nullability": "NULLABLE"
            },
            {
                "name": "mobile",
                "schema": {
                    "type": "string",
                    "description": "手机号。"
                },
                "description": "手机号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sex",
                "schema": {
                    "type": "string",
                    "description": "性别。"
                },
                "description": "性别。",
                "nullability": "NULLABLE"
            },
            {
                "name": "avatar",
                "schema": {
                    "type": "string",
                    "description": "头像地址。"
                },
                "description": "头像地址。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userProfileUpdateInput",
        "class_name": "UserProfileUpdateCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "当前用户资料更新输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030013,
        "kind": "INPUT",
        "name": "用户状态输入",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "用户编号。"
                },
                "description": "用户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "用户状态。"
                },
                "description": "用户状态。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userStatusInput",
        "class_name": "UserStatusCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "管理员修改用户状态输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030012,
        "kind": "INPUT",
        "name": "用户密码输入",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "用户编号。"
                },
                "description": "用户编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "password",
                "schema": {
                    "type": "string",
                    "description": "新密码。"
                },
                "description": "新密码。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userPasswordInput",
        "class_name": "UserPasswordCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "管理员修改用户密码输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030011,
        "kind": "STRUCTURE",
        "name": "用户导入完成通知",
        "fields": [
            {
                "name": "operatorUserId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "操作用户编号",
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
                "description": "租户编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "importedUserCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "已导入用户数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "updateSupport",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Boolean"
                },
                "description": "是否支持更新",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userImportCompletedNotification",
        "class_name": "UserImportCompletedNotification",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "用户 Excel 导入成功后发送给当前操作人的通知。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030010,
        "kind": "STRUCTURE",
        "name": "用户 Excel 目录",
        "fields": [
            {
                "name": "departmentIdsByName",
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
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "kotlin.Long"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "description": "按名称匹配的部门编号集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "roleIdsByName",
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
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "kotlin.Long"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "description": "按名称匹配的角色编号集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "dictionaries",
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
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.platform.crud.CrudExcelDictionaryOption"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "description": "字典集合",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "systemUserExcelCatalog",
        "class_name": "SystemUserExcelCatalog",
        "feature_id": -202608221200001,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "用户 Excel 导入使用的部门、角色和字典目录。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030009,
        "kind": "STRUCTURE",
        "name": "系统权限快照",
        "fields": [
            {
                "name": "user",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.system.user.generated.entity.SystemUser"
                },
                "description": "用户",
                "nullability": "NON_NULL"
            },
            {
                "name": "roles",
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
                "description": "角色集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "permissions",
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
                "description": "权限集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "menus",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.user.generated.entity.SystemMenu"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "菜单集合",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "systemPermissionSnapshot",
        "class_name": "SystemPermissionSnapshot",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "当前数据库用户的权限快照。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030008,
        "kind": "STRUCTURE",
        "name": "系统登录身份",
        "fields": [
            {
                "name": "userId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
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
                "description": "用户类型",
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
                "description": "租户编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "permissions",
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
                "description": "权限集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "roles",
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
                "description": "角色集合",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "systemLoginIdentity",
        "class_name": "SystemLoginIdentity",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "数据库用户登录后的身份。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030007,
        "kind": "STRUCTURE",
        "name": "用户角色分配输入",
        "fields": [
            {
                "name": "userId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "用户编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "roleIds",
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
                    "qualifiedName": "kotlin.collections.Set"
                },
                "description": "角色编号集合",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_SET"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "userRoleAssignInput",
        "class_name": "UserRoleAssignCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "用户角色分配输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030006,
        "kind": "STRUCTURE",
        "name": "角色数据范围分配输入",
        "fields": [
            {
                "name": "roleId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "角色编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "dataScope",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "数据范围",
                "nullability": "NULLABLE"
            },
            {
                "name": "dataScopeDeptIds",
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
                    "qualifiedName": "kotlin.collections.Set"
                },
                "description": "数据范围部门编号集合",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_SET"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "roleDataScopeAssignInput",
        "class_name": "RoleDataScopeAssignCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "角色数据范围分配输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030005,
        "kind": "STRUCTURE",
        "name": "角色菜单分配输入",
        "fields": [
            {
                "name": "roleId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "角色编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "menuIds",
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
                    "qualifiedName": "kotlin.collections.Set"
                },
                "description": "菜单编号集合",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_SET"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "roleMenuAssignInput",
        "class_name": "RoleMenuAssignCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "角色菜单分配输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030004,
        "kind": "INPUT",
        "name": "菜单修改父级输入",
        "fields": [
            {
                "name": "nodeId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "菜单编号。"
                },
                "description": "菜单编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "parentId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "父菜单编号。"
                },
                "description": "父菜单编号。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "menuChangeParentInput",
        "class_name": "MenuChangeParentCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "菜单修改父级输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030003,
        "kind": "INPUT",
        "name": "菜单移动输入",
        "fields": [
            {
                "name": "sourceId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "源菜单编号。"
                },
                "description": "源菜单编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "targetId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "目标菜单编号。"
                },
                "description": "目标菜单编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "dropType",
                "schema": {
                    "type": "string",
                    "description": "放置方式。"
                },
                "description": "放置方式。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "menuMoveInput",
        "class_name": "MenuMoveCommand",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "菜单树拖拽移动输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030002,
        "kind": "INPUT",
        "name": "菜单查询",
        "fields": [
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "菜单名称。"
                },
                "description": "菜单名称。",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "菜单状态。"
                },
                "description": "菜单状态。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "menuQuery",
        "class_name": "MenuQuery",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "菜单查询条件。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210030001,
        "kind": "INPUT",
        "name": "角色分页查询",
        "fields": [
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "角色名称。"
                },
                "description": "角色名称。",
                "nullability": "NULLABLE"
            },
            {
                "name": "code",
                "schema": {
                    "type": "string",
                    "description": "角色编码。"
                },
                "description": "角色编码。",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "角色状态。"
                },
                "description": "角色状态。",
                "nullability": "NULLABLE"
            },
            {
                "name": "createTimeStart",
                "schema": {
                    "type": "string",
                    "format": "date-time",
                    "description": "创建时间起点。"
                },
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
                "description": "页码。",
                "nullability": "NON_NULL"
            },
            {
                "name": "pageSize",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "每页数量。"
                },
                "description": "每页数量。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "rolePageQuery",
        "class_name": "RolePageQuery",
        "feature_id": -202608221200001,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "角色分页查询条件。",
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
        "id": -202608210031010,
        "name": "用户导入完成发布器",
        "path": "/system/user-import-completion",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "UserImportCompletionPublisher",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "发布导入完成通知",
                "path": "/system/user-import-completion/publish",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "notification",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "userImportCompletedNotification"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "通知"
                    }
                ],
                "operationCode": "publish",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "发布用户导入完成通知。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "userImportCompletionPublisher",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031009,
        "name": "密码哈希器",
        "path": "/system/password-hasher",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "PasswordHasher",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "计算密码摘要",
                "path": "/system/password-hasher/hash",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "rawPassword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "原始密码"
                    }
                ],
                "suspending": false,
                "responseBody": {
                    "schema": {
                        "type": "string"
                    },
                    "required": true
                },
                "operationCode": "hash",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "匹配密码摘要",
                "path": "/system/password-hasher/matches",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "rawPassword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "原始密码"
                    },
                    {
                        "name": "encodedPassword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "编码后的密码"
                    }
                ],
                "suspending": false,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "matches",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "密码哈希和摘要匹配 SPI。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "passwordHasher",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031008,
        "name": "用户应用服务",
        "path": "/system/user-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "UserService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "创建用户",
                "path": "/system/user-domain/create",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "user",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemUser"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "systemUser"
                        }
                    },
                    "required": true
                },
                "operationCode": "create",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "保存用户",
                "path": "/system/user-domain/upsert",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "user",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemUser"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "systemUser"
                        }
                    },
                    "required": true
                },
                "operationCode": "upsert",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新用户",
                "path": "/system/user-domain/update",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "user",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemUser"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int32"
                    },
                    "required": true
                },
                "operationCode": "update",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "分页查询用户",
                "path": "/system/user-domain/page",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "query",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "userPageQuery"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "查询条件"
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
                                    "qualifiedName": "site.addzero.biz.system.user.generated.entity.SystemUser"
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
                "name": "查询精简用户列表",
                "path": "/system/user-domain/simple-list",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemUser"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findSimpleList",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新用户密码",
                "path": "/system/user-domain/update-password",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "userPasswordInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "updatePassword",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新用户状态",
                "path": "/system/user-domain/update-status",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "userStatusInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "updateStatus",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询个人资料",
                "path": "/system/user-domain/profile",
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
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "systemUser"
                        }
                    },
                    "required": false
                },
                "operationCode": "findProfile",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新个人资料",
                "path": "/system/user-domain/profile",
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
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "userProfileUpdateInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "updateProfile",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新个人密码",
                "path": "/system/user-domain/profile-password",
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
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "userProfilePasswordInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "updateProfilePassword",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "用户写入、分页、状态、密码和个人资料管理。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "userApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031007,
        "name": "用户注册服务",
        "path": "/system/registration-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "UserRegistrationService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "注册用户",
                "path": "/system/registration-domain/register",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.starter.security.RegistrationCommand"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.starter.security.RegisteredIdentity"
                        }
                    },
                    "required": true
                },
                "operationCode": "register",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "校验配置并注册系统用户。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "userRegistration",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031006,
        "name": "系统用户认证服务",
        "path": "/system/authentication-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "SystemAuthenticationService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "认证系统用户",
                "path": "/system/authentication-domain/authenticate",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "username",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "用户账号"
                    },
                    {
                        "name": "password",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "密码"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "systemLoginIdentity"
                        }
                    },
                    "required": false
                },
                "operationCode": "authenticate",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询权限快照",
                "path": "/system/authentication-domain/permission-snapshot",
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
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "systemPermissionSnapshot"
                        }
                    },
                    "required": false
                },
                "operationCode": "findPermissionSnapshot",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "系统用户登录认证与权限聚合。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "systemAuthentication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031005,
        "name": "角色应用服务",
        "path": "/system/role-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "RoleService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "创建角色",
                "path": "/system/role-domain/create",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "role",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemRole"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "角色"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "systemRole"
                        }
                    },
                    "required": true
                },
                "operationCode": "create",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "保存角色",
                "path": "/system/role-domain/upsert",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "role",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemRole"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "角色"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "systemRole"
                        }
                    },
                    "required": true
                },
                "operationCode": "upsert",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新角色",
                "path": "/system/role-domain/update",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "role",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemRole"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "角色"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int32"
                    },
                    "required": true
                },
                "operationCode": "update",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "删除角色",
                "path": "/system/role-domain/delete",
                "method": "DELETE",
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
                        "description": "编号"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "delete",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "批量删除角色",
                "path": "/system/role-domain/delete-list",
                "method": "DELETE",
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
                        "description": "编号集合"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "deleteList",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "分页查询角色",
                "path": "/system/role-domain/page",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "query",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "rolePageQuery"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "查询条件"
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
                                    "qualifiedName": "site.addzero.biz.system.user.generated.entity.SystemRole"
                                }
                            ],
                            "qualifiedName": "site.addzero.platform.core.PageResult"
                        }
                    },
                    "required": true
                },
                "operationCode": "findPage",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "角色写入、删除和分页查询。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "roleApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031004,
        "name": "权限分配服务",
        "path": "/system/permission-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "PermissionService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "查询角色菜单编号",
                "path": "/system/permission-domain/role-menu-ids",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "roleId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "角色编号"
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
                                    "qualifiedName": "kotlin.Long"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.Set"
                        }
                    },
                    "required": true
                },
                "operationCode": "findRoleMenuIds",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "分配角色菜单",
                "path": "/system/permission-domain/assign-role-menus",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "roleMenuAssignInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "assignRoleMenus",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "分配角色数据范围",
                "path": "/system/permission-domain/assign-role-data-scope",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "roleDataScopeAssignInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "assignRoleDataScope",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询用户角色编号",
                "path": "/system/permission-domain/user-role-ids",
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
                                    "qualifiedName": "kotlin.Long"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.Set"
                        }
                    },
                    "required": true
                },
                "operationCode": "findUserRoleIds",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "分配用户角色",
                "path": "/system/permission-domain/assign-user-roles",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "userRoleAssignInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "assignUserRoles",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "角色菜单、数据范围和用户角色分配。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "permissionApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031003,
        "name": "菜单应用服务",
        "path": "/system/menu-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "MenuService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "查询菜单列表",
                "path": "/system/menu-domain/list",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "query",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "menuQuery"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "查询条件"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemMenu"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findList",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询精简菜单列表",
                "path": "/system/menu-domain/simple-list",
                "method": "GET",
                "transport": "INTERNAL",
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemMenu"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findSimpleList",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询菜单树",
                "path": "/system/menu-domain/tree",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "keyword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关键词"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemMenu"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findTree",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询菜单面包屑",
                "path": "/system/menu-domain/breadcrumb",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "nodeId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "节点编号"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemMenu"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findBreadcrumb",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "修改菜单父级",
                "path": "/system/menu-domain/change-parent",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "menuChangeParentInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "changeParent",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "移动菜单",
                "path": "/system/menu-domain/move",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "menuMoveInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "move",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "菜单列表、树、移动和父级调整。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "menuApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031002,
        "name": "部门应用服务",
        "path": "/system/dept-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "DepartmentService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "查询部门树",
                "path": "/system/dept-domain/tree",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "keyword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关键词"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemDept"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findTree",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询部门面包屑",
                "path": "/system/dept-domain/breadcrumb",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "nodeId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "节点编号"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "systemDept"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findBreadcrumb",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "修改部门父级",
                "path": "/system/dept-domain/change-parent",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "departmentChangeParentInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "changeParent",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "移动部门",
                "path": "/system/dept-domain/move",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "departmentMoveInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "move",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "部门树查询、移动和父级调整。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "departmentApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210031001,
        "name": "管理端短信认证服务",
        "path": "/system/auth-sms",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "AuthSmsService",
        "feature_id": -202608221200001,
        "operations": [
            {
                "name": "短信登录",
                "path": "/system/auth-sms/login",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "mobile",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "手机号"
                    },
                    {
                        "name": "code",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "编码"
                    },
                    {
                        "name": "usedIp",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "使用 IP"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.starter.security.SmsLoginIdentity"
                        }
                    },
                    "required": true
                },
                "operationCode": "login",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "发送短信验证码",
                "path": "/system/auth-sms/send-code",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "mobile",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "手机号"
                    },
                    {
                        "name": "scene",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "场景"
                    },
                    {
                        "name": "createIp",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "创建 IP"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "sendCode",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "短信重置密码",
                "path": "/system/auth-sms/reset-password",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "mobile",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "手机号"
                    },
                    {
                        "name": "code",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "编码"
                    },
                    {
                        "name": "password",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "密码"
                    },
                    {
                        "name": "usedIp",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "使用 IP"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "resetPassword",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:30:00",
        "description": "管理端短信登录、验证码发送和密码重置。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "authSms",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);
