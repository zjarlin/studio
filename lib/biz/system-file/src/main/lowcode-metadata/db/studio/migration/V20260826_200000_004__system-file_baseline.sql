INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700008,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:12:00",
        "display_name": "文件管理",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700008,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
                "menuPathPrefixes": [
                    "/infra/file"
                ],
                "dictionaryTypePrefixes": [
                    "infra_file_"
                ]
            },
            "description": "文件元数据和内容访问。",
            "scanPackage": "site.addzero.biz.system.file",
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
        "id": -202608221200012,
        "name": "文件管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700008,
        "create_time": "2026-08-22T12:00:00",
        "description": "文件元数据与内容访问。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "file"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -5026,
        "name": "系统文件",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 18,
        "class_name": "StoredFile",
        "feature_id": -202608221200012,
        "model_code": "storedFile",
        "model_type": "ENTITY",
        "table_name": "infra_file",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T15:03:20",
        "route_config": {
            "path": "/infra/file",
            "tree": null,
            "excel": null,
            "className": "StoredFile",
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
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "文件名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "path",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "文件逻辑路径。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "size",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "文件大小，单位为字节。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "type",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "文件 MIME 类型。",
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
                    "name": "url",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "文件公开访问地址。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "系统文件。\n\n文件内容通过统一对象存储能力保存。",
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
                    "description": "文件名称。",
                    "propertyName": "name",
                    "parameterName": "name",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "文件逻辑路径。",
                    "propertyName": "path",
                    "parameterName": "path",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "文件大小，单位为字节。",
                    "propertyName": "size",
                    "parameterName": "size",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "文件 MIME 类型。",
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
                    "description": "文件公开访问地址。",
                    "propertyName": "url",
                    "parameterName": "url",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "customOperations": [
                {
                    "name": "删除文件",
                    "path": "/infra/file/delete",
                    "method": "DELETE",
                    "transport": "HTTP",
                    "parameters": [
                        {
                            "name": "id",
                            "schema": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "文件 ID。"
                        }
                    ],
                    "description": "删除文件元数据及对象存储内容。",
                    "responseBody": {
                        "schema": {
                            "type": "boolean"
                        },
                        "description": "是否删除成功。"
                    },
                    "authenticated": true,
                    "operationCode": "deleteFile",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                },
                {
                    "name": "读取文件内容",
                    "path": "/infra/file/content/{id}",
                    "method": "GET",
                    "transport": "HTTP",
                    "parameters": [
                        {
                            "name": "id",
                            "schema": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "location": "PATH",
                            "required": true,
                            "description": "文件 ID。"
                        },
                        {
                            "name": "Range",
                            "schema": {
                                "type": "string"
                            },
                            "location": "HEADER",
                            "required": false,
                            "description": "可选字节范围。"
                        },
                        {
                            "name": "If-Range",
                            "schema": {
                                "type": "string"
                            },
                            "location": "HEADER",
                            "required": false,
                            "description": "范围请求使用的文件版本校验值。"
                        },
                        {
                            "name": "If-None-Match",
                            "schema": {
                                "type": "string"
                            },
                            "location": "HEADER",
                            "required": false,
                            "description": "ETag 缓存校验值。"
                        },
                        {
                            "name": "If-Modified-Since",
                            "schema": {
                                "type": "string"
                            },
                            "location": "HEADER",
                            "required": false,
                            "description": "最后修改时间缓存校验值。"
                        }
                    ],
                    "description": "\n后端统一静态资源访问接口。FileUploadOutput.url 指向该接口的相对路径。\n接口直接返回公开文件的二进制内容，不使用 CommonResult 包装，可用于安全媒体预览和其他文件下载，同时支持普通下载、HEAD 元数据查询、Range 断点续传和条件缓存。\n文件内容由宿主通过 app.objectStorage.type 选中的单个 ObjectStorage provider 读取，不按文件记录的 uploadType 动态切换。当前仓库提供 pg 和 minio provider；独立 s3 与 local provider 尚未实现，不能视为已适配。\n\n断点续传流程：\n1. 保存上次响应的 ETag，以及本地已完整写入的字节数 N。\n2. 继续下载时发送 Range: bytes=N- 和 If-Range: {ETag}。\n3. 收到 206 时按 Content-Range 校验后追加；收到 200 时说明版本已变化，必须覆盖旧内容；收到 416 时按 Content-Range 中的总长度重新确认本地进度。\n4. 仅查询文件长度和版本时可发送 HEAD，同一路径返回响应头但不返回正文。\n\nIf-None-Match 和 If-Modified-Since 用于缓存校验，命中时返回 304，不传输正文。\n\n\n安全响应策略：所有 GET、Range、HEAD 和条件请求响应均返回 X-Content-Type-Options: nosniff。只有明确允许的位图、音频和视频 MIME 类型使用 Content-Disposition: inline；HTML、SVG、XML、JavaScript、PDF、未知或无效类型使用 Content-Disposition: attachment。",
                    "responseBody": {
                        "schema": {
                            "type": "string",
                            "format": "binary"
                        },
                        "required": true,
                        "contentType": "application/octet-stream",
                        "description": "文件二进制内容。"
                    },
                    "authenticated": false,
                    "operationCode": "getFileContent",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": false
                },
                {
                    "name": "查询上传进度",
                    "path": "/infra/file/upload-progress",
                    "method": "GET",
                    "transport": "HTTP",
                    "parameters": [
                        {
                            "name": "uploadId",
                            "schema": {
                                "type": "string"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "上传任务编号。"
                        }
                    ],
                    "description": "查询指定上传任务的最新进度快照。",
                    "responseBody": {
                        "schema": {
                            "typeRef": {
                                "dtoCode": "fileUploadProgressOutput"
                            }
                        },
                        "description": "上传进度快照。"
                    },
                    "authenticated": true,
                    "operationCode": "getUploadProgress",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                },
                {
                    "name": "订阅上传进度",
                    "path": "/infra/file/upload-progress/stream",
                    "method": "GET",
                    "transport": "SSE",
                    "parameters": [
                        {
                            "name": "uploadId",
                            "schema": {
                                "type": "string"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "上传任务编号。"
                        }
                    ],
                    "description": "以 SSE progress 事件推送上传进度，发送终态后结束。",
                    "responseBody": {
                        "schema": {
                            "typeRef": {
                                "dtoCode": "fileUploadProgressOutput"
                            }
                        },
                        "required": true,
                        "contentType": "text/event-stream",
                        "description": "progress 事件中的上传进度。"
                    },
                    "authenticated": true,
                    "operationCode": "observeUploadProgress",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": false
                },
                {
                    "name": "上传文件",
                    "path": "/infra/file/upload",
                    "method": "POST",
                    "transport": "HTTP",
                    "description": "Yudao 兼容上传接口。CommonResult.data 直接返回 GET /infra/file/content/{id} 的相对路径；业务表原样保存该相对路径，浏览器通过当前前端同源代理访问。",
                    "requestBody": {
                        "schema": {
                            "type": "object",
                            "required": [
                                "file"
                            ],
                            "properties": {
                                "file": {
                                    "type": "string",
                                    "format": "binary"
                                },
                                "directory": {
                                    "type": "string"
                                },
                                "keepOriginalName": {
                                    "type": "boolean"
                                }
                            }
                        },
                        "required": true,
                        "contentType": "multipart/form-data",
                        "description": "单文件上传表单。"
                    },
                    "responseBody": {
                        "schema": {
                            "type": "string",
                            "description": "GET /infra/file/content/{id} 的相对路径。"
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": "Yudao 兼容上传结果，data 为统一内容接口的相对路径。"
                    },
                    "authenticated": true,
                    "operationCode": "uploadFile",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                },
                {
                    "name": "上传文件（含编号）",
                    "path": "/infra/file/upload-with-id",
                    "method": "POST",
                    "transport": "HTTP",
                    "description": "与 uploadFile 共享上传、SHA-256 去重和对象存储逻辑，CommonResult.data 返回字符串 id 和相对 url。",
                    "requestBody": {
                        "schema": {
                            "type": "object",
                            "required": [
                                "file"
                            ],
                            "properties": {
                                "file": {
                                    "type": "string",
                                    "format": "binary"
                                },
                                "directory": {
                                    "type": "string"
                                },
                                "keepOriginalName": {
                                    "type": "boolean"
                                }
                            }
                        },
                        "required": true,
                        "contentType": "multipart/form-data",
                        "description": "单文件上传表单。"
                    },
                    "responseBody": {
                        "schema": {
                            "typeRef": {
                                "dtoCode": "fileUploadOutput"
                            }
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": "文件上传结果，仅包含字符串 id 和相对 url。"
                    },
                    "authenticated": true,
                    "operationCode": "uploadFileWithId",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                },
                {
                    "name": "上传文件夹",
                    "path": "/infra/file/upload-folder",
                    "method": "POST",
                    "transport": "HTTP",
                    "description": "按相对路径批量上传文件夹中的文件。",
                    "requestBody": {
                        "schema": {
                            "type": "object",
                            "required": [
                                "files",
                                "relativePaths"
                            ],
                            "properties": {
                                "files": {
                                    "type": "array",
                                    "items": {
                                        "type": "string",
                                        "format": "binary"
                                    }
                                },
                                "directory": {
                                    "type": "string"
                                },
                                "relativePaths": {
                                    "type": "array",
                                    "items": {
                                        "type": "string"
                                    }
                                },
                                "keepOriginalName": {
                                    "type": "boolean"
                                }
                            }
                        },
                        "required": true,
                        "contentType": "multipart/form-data",
                        "description": "文件与相对路径按顺序一一对应。"
                    },
                    "responseBody": {
                        "schema": {
                            "type": "array",
                            "items": {
                                "type": "string"
                            }
                        },
                        "description": "上传后的文件逻辑路径列表。"
                    },
                    "authenticated": true,
                    "operationCode": "uploadFolder",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                },
                {
                    "name": "流式上传文件",
                    "path": "/infra/file/upload-stream-with-id",
                    "method": "POST",
                    "transport": "HTTP",
                    "parameters": [
                        {
                            "name": "uploadId",
                            "schema": {
                                "type": "string"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "上传任务编号。"
                        },
                        {
                            "name": "name",
                            "schema": {
                                "type": "string"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "文件名称。"
                        },
                        {
                            "name": "size",
                            "schema": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "文件总字节数。"
                        },
                        {
                            "name": "type",
                            "schema": {
                                "type": "string"
                            },
                            "location": "QUERY",
                            "required": false,
                            "description": "文件 MIME 类型。"
                        },
                        {
                            "name": "directory",
                            "schema": {
                                "type": "string"
                            },
                            "location": "QUERY",
                            "required": false,
                            "description": "对象存储目录。"
                        },
                        {
                            "name": "keepOriginalName",
                            "schema": {
                                "type": "boolean"
                            },
                            "location": "QUERY",
                            "required": false,
                            "description": "是否保留原文件名。"
                        }
                    ],
                    "description": "以原始请求体上传单个文件并记录进度。完成时 CommonResult.data 返回字符串 id 和相对 url。",
                    "requestBody": {
                        "schema": {
                            "type": "string",
                            "format": "binary"
                        },
                        "required": true,
                        "contentType": "application/octet-stream",
                        "description": "文件原始字节。"
                    },
                    "responseBody": {
                        "schema": {
                            "typeRef": {
                                "dtoCode": "fileUploadOutput"
                            }
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": "文件上传结果，仅包含字符串 id 和相对 url。"
                    },
                    "authenticated": true,
                    "operationCode": "uploadStreamWithId",
                    "implementation": "EXISTING_REST",
                    "responseEnvelope": true
                }
            ],
            "enabledOperations": [
                "PAGE"
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "properties": [
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "description": "系统文件。\n\n文件内容通过统一对象存储能力保存。",
            "queryFields": [
            ],
            "microServiceName": null,
            "formulaProperties": [
                {
                    "kind": "KOTLIN",
                    "label": "文件公开访问地址",
                    "nullable": false,
                    "expression": "\"/infra/file/content/$id\"",
                    "kotlinType": "String",
                    "description": "根据文件编号计算的统一内容接口相对路径。",
                    "dependencies": [
                        "id"
                    ],
                    "propertyCode": "url"
                }
            ],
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
        "id": -700233,
        "label": "文件名称",
        "remark": "文件名称。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 1,
        "required": false,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T18:56:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700234,
        "label": "文件逻辑路径",
        "remark": "文件逻辑路径。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 2,
        "required": true,
        "db_column": "path",
        "dict_code": null,
        "field_code": "path",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T18:56:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700235,
        "label": "文件大小",
        "remark": "文件大小，单位为字节。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 3,
        "required": true,
        "db_column": "size",
        "dict_code": null,
        "field_code": "size",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-18T18:56:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700236,
        "label": "文件 MIME 类型",
        "remark": "文件 MIME 类型。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 4,
        "required": false,
        "db_column": "type",
        "dict_code": null,
        "field_code": "type",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T18:56:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081409008,
        "label": "是否公开访问",
        "remark": "是否允许通过公开内容接口访问。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 90,
        "required": true,
        "db_column": "public_access",
        "dict_code": null,
        "field_code": "publicAccess",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-18T18:52:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820300,
        "label": "内容 SHA-256",
        "remark": "文件内容的 SHA-256，用于后端幂等上传。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 91,
        "required": false,
        "db_column": "content_sha256",
        "dict_code": null,
        "field_code": "contentSha256",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-18T20:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:30:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": false,
        "list_visible": false,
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
        "id": -800212,
        "label": "文件名称。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 1,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800213,
        "label": "文件逻辑路径。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 2,
        "query_code": "path",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800214,
        "label": "文件大小，单位为字节。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 3,
        "query_code": "size",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800215,
        "label": "文件 MIME 类型。",
        "creator": null,
        "updater": null,
        "model_id": -5026,
        "order_no": 4,
        "query_code": "type",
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
        "id": -900211,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800215,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900212,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800214,
        "field_code": "size",
        "param_name": "size",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900213,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800213,
        "field_code": "path",
        "param_name": "path",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900214,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800212,
        "field_code": "name",
        "param_name": "name",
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
        "id": -202608201220001,
        "status": 1,
        "creator": null,
        "updater": null,
        "feature_id": -202608221200012,
        "group_code": "fileConstants",
        "create_time": "2026-08-20T12:20:00",
        "description": "文件管理功能使用的业务常量。",
        "object_name": "FileConstants",
        "update_time": "2026-08-20T12:20:00"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_constant_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_constant_item, $code_studio_baseline$
[
    {
        "id": -202608201221001,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:20:00",
        "description": "文件等待上传。",
        "update_time": "2026-08-20T12:20:00",
        "constant_name": "STATUS_WAITING",
        "constant_value": "WAITING",
        "constant_group_id": -202608201220001
    },
    {
        "id": -202608201221002,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:20:00",
        "description": "文件正在上传。",
        "update_time": "2026-08-20T12:20:00",
        "constant_name": "STATUS_UPLOADING",
        "constant_value": "UPLOADING",
        "constant_group_id": -202608201220001
    },
    {
        "id": -202608201221003,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:20:00",
        "description": "文件上传已完成。",
        "update_time": "2026-08-20T12:20:00",
        "constant_name": "STATUS_COMPLETED",
        "constant_value": "COMPLETED",
        "constant_group_id": -202608201220001
    },
    {
        "id": -202608201221004,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "value_type": "STRING",
        "create_time": "2026-08-20T12:20:00",
        "description": "文件上传失败。",
        "update_time": "2026-08-20T12:20:00",
        "constant_name": "STATUS_FAILED",
        "constant_value": "FAILED",
        "constant_group_id": -202608201220001
    },
    {
        "id": -202608201221005,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "value_type": "INT",
        "create_time": "2026-08-20T12:20:00",
        "description": "文件逻辑路径已存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:20:00",
        "constant_name": "FILE_PATH_EXISTS",
        "constant_value": "1001003000",
        "constant_group_id": -202608201220001
    },
    {
        "id": -202608201221006,
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 60,
        "value_type": "INT",
        "create_time": "2026-08-20T12:20:00",
        "description": "文件不存在时返回的业务错误码。",
        "update_time": "2026-08-20T12:20:00",
        "constant_name": "FILE_NOT_EXISTS",
        "constant_value": "1001003001",
        "constant_group_id": -202608201220001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608241720001,
        "kind": "OUTPUT",
        "name": "文件上传输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "string",
                    "description": "文件编号。雪花 ID 在 JSON 中按字符串返回，前端不得转换为 number。"
                },
                "sourcePath": "id",
                "description": "文件编号。雪花 ID 在 JSON 中按字符串返回，前端不得转换为 number。",
                "nullability": "NON_NULL"
            },
            {
                "name": "url",
                "schema": {
                    "type": "string",
                    "description": "统一静态资源接口 GET /infra/file/content/{id} 的相对路径。"
                },
                "sourcePath": "url",
                "description": "统一静态资源接口 GET /infra/file/content/{id} 的相对路径。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "fileUploadOutput",
        "class_name": "FileUploadOutput",
        "feature_id": -202608221200012,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-24T17:20:00",
        "description": "单文件上传结果。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202138005,
        "kind": "STRUCTURE",
        "name": "暂存文件夹上传",
        "fields": [
            {
                "name": "files",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.system.file.generated.dto.StagedFile"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "sourcePath": "files",
                "description": "文件集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "relativePaths",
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
                "sourcePath": "relativePaths",
                "description": "相对路径集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "directory",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "directory",
                "description": "目录",
                "nullability": "NULLABLE"
            },
            {
                "name": "keepOriginalName",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Boolean"
                },
                "sourcePath": "keepOriginalName",
                "description": "是否保留原文件名",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "stagedFolderUpload",
        "class_name": "StagedFolderUpload",
        "feature_id": -202608221200012,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:38:00",
        "description": "文件夹 multipart 解析后的内部状态。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202138004,
        "kind": "STRUCTURE",
        "name": "暂存单文件上传",
        "fields": [
            {
                "name": "file",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.system.file.generated.dto.StagedFile"
                },
                "sourcePath": "file",
                "description": "文件",
                "nullability": "NON_NULL"
            },
            {
                "name": "directory",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "directory",
                "description": "目录",
                "nullability": "NULLABLE"
            },
            {
                "name": "keepOriginalName",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Boolean"
                },
                "sourcePath": "keepOriginalName",
                "description": "是否保留原文件名",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "stagedSingleUpload",
        "class_name": "StagedSingleUpload",
        "feature_id": -202608221200012,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:38:00",
        "description": "单文件 multipart 解析后的内部状态。",
        "super_types": [
        ],
        "update_time": "2026-08-25T15:23:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202138003,
        "kind": "STRUCTURE",
        "name": "暂存文件",
        "fields": [
            {
                "name": "path",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "java.nio.file.Path"
                },
                "sourcePath": "path",
                "description": "路径",
                "nullability": "NON_NULL"
            },
            {
                "name": "originalFileName",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "originalFileName",
                "description": "原文件名",
                "nullability": "NULLABLE"
            },
            {
                "name": "contentType",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "contentType",
                "description": "内容类型",
                "nullability": "NULLABLE"
            },
            {
                "name": "contentLength",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "contentLength",
                "description": "内容长度",
                "nullability": "NON_NULL"
            },
            {
                "name": "contentSha256",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "contentSha256",
                "description": "内容 SHA-256",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "stagedFile",
        "class_name": "StagedFile",
        "feature_id": -202608221200012,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:38:00",
        "description": "multipart 内容写入临时文件后的内部状态。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202138002,
        "kind": "OUTPUT",
        "name": "文件上传进度输出",
        "fields": [
            {
                "name": "uploadId",
                "schema": {
                    "type": "string",
                    "description": "上传任务编号。"
                },
                "sourcePath": "uploadId",
                "description": "上传任务编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "status",
                "schema": {
                    "type": "string",
                    "description": "上传状态。"
                },
                "sourcePath": "status",
                "description": "上传状态。",
                "nullability": "NON_NULL"
            },
            {
                "name": "totalBytes",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "文件总字节数。"
                },
                "sourcePath": "totalBytes",
                "description": "文件总字节数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "uploadedBytes",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "已上传字节数。"
                },
                "sourcePath": "uploadedBytes",
                "description": "已上传字节数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "percent",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "上传百分比。"
                },
                "sourcePath": "percent",
                "description": "上传百分比。",
                "nullability": "NON_NULL"
            },
            {
                "name": "fileId",
                "schema": {
                    "type": "string",
                    "description": "完成后的文件编号。雪花 ID 在 JSON 中按字符串返回。"
                },
                "sourcePath": "fileId",
                "description": "完成后的文件编号。雪花 ID 在 JSON 中按字符串返回。",
                "nullability": "NULLABLE"
            },
            {
                "name": "errorMessage",
                "schema": {
                    "type": "string",
                    "description": "失败信息。"
                },
                "sourcePath": "errorMessage",
                "description": "失败信息。",
                "nullability": "NULLABLE"
            },
            {
                "name": "updateTime",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "更新时间戳。"
                },
                "sourcePath": "updateTime",
                "description": "更新时间戳。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "fileUploadProgressOutput",
        "class_name": "FileUploadProgressOutput",
        "feature_id": -202608221200012,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:38:00",
        "description": "流式上传的实时进度快照。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608202138001,
        "kind": "STRUCTURE",
        "name": "文件上传输入",
        "fields": [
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
                "name": "directory",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "directory",
                "description": "目录",
                "nullability": "NULLABLE"
            },
            {
                "name": "contentType",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "contentType",
                "description": "内容类型",
                "nullability": "NULLABLE"
            },
            {
                "name": "contentLength",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "sourcePath": "contentLength",
                "description": "内容长度",
                "nullability": "NON_NULL"
            },
            {
                "name": "contentSha256",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "sourcePath": "contentSha256",
                "description": "内容 SHA-256",
                "nullability": "NON_NULL"
            },
            {
                "name": "keepOriginalName",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Boolean"
                },
                "sourcePath": "keepOriginalName",
                "description": "是否保留原文件名",
                "nullability": "NON_NULL"
            },
            {
                "name": "publicAccess",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Boolean"
                },
                "sourcePath": "publicAccess",
                "description": "是否公开访问",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "BOOLEAN",
                    "value": "true"
                }
            },
            {
                "name": "openStream",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "java.io.InputStream"
                        }
                    ],
                    "qualifiedName": "kotlin.Function0"
                },
                "sourcePath": "openStream",
                "description": "打开流函数",
                "nullability": "NON_NULL"
            },
            {
                "name": "onProgress",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "kotlin.Long"
                        },
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "kotlin.Unit"
                        }
                    ],
                    "qualifiedName": "kotlin.Function1"
                },
                "sourcePath": "onProgress",
                "description": "进度回调",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "fileUploadInput",
        "class_name": "FileUploadInput",
        "feature_id": -202608221200012,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T21:38:00",
        "description": "对象存储上传使用的内部流式输入。",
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
        "id": -202608202138102,
        "name": "文件上传进度服务",
        "path": "/infra/file",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "FileUploadProgressService",
        "feature_id": -202608221200012,
        "operations": [
            {
                "name": "开始上传",
                "path": "/infra/file/upload-progress/start",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "uploadId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "上传任务编号"
                    },
                    {
                        "name": "totalBytes",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "总字节数"
                    }
                ],
                "suspending": false,
                "operationCode": "start",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "报告上传进度",
                "path": "/infra/file/upload-progress/report",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "uploadId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "上传任务编号"
                    },
                    {
                        "name": "totalBytes",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "总字节数"
                    },
                    {
                        "name": "uploadedBytes",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "已上传字节数"
                    }
                ],
                "suspending": false,
                "operationCode": "report",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "完成上传",
                "path": "/infra/file/upload-progress/complete",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "uploadId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "上传任务编号"
                    },
                    {
                        "name": "totalBytes",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "总字节数"
                    },
                    {
                        "name": "fileId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "文件编号"
                    }
                ],
                "suspending": false,
                "operationCode": "complete",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "标记上传失败",
                "path": "/infra/file/upload-progress/fail",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "uploadId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "上传任务编号"
                    },
                    {
                        "name": "totalBytes",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "总字节数"
                    },
                    {
                        "name": "uploadedBytes",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "已上传字节数"
                    },
                    {
                        "name": "errorMessage",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "错误信息"
                    }
                ],
                "suspending": false,
                "operationCode": "fail",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询上传进度",
                "path": "/infra/file/upload-progress",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "uploadId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "上传任务编号"
                    }
                ],
                "suspending": false,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "fileUploadProgressOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "get",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "观察上传进度",
                "path": "/infra/file/upload-progress/stream",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "uploadId",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "上传任务编号"
                    }
                ],
                "suspending": false,
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.system.file.generated.dto.FileUploadProgressOutput"
                                }
                            ],
                            "qualifiedName": "kotlinx.coroutines.flow.Flow"
                        }
                    },
                    "required": true
                },
                "operationCode": "observe",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-20T21:38:00",
        "description": "记录、查询并观察文件上传进度。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "fileUploadProgress",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608202138101,
        "name": "文件应用服务",
        "path": "/infra/file",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "FileApplicationService",
        "feature_id": -202608221200012,
        "operations": [
            {
                "name": "上传文件",
                "path": "/infra/file/upload",
                "method": "POST",
                "transport": "INTERNAL",
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "fileUploadInput"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "storedFile"
                        }
                    },
                    "required": true
                },
                "operationCode": "upload",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询文件",
                "path": "/infra/file/get",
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
                        "description": "编号"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "storedFile"
                        }
                    },
                    "required": true
                },
                "operationCode": "find",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询文件内容元数据",
                "path": "/infra/file/content-metadata",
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
                        "description": "编号"
                    },
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "storedFile"
                        }
                    },
                    "required": true
                },
                "operationCode": "findContent",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "写出文件内容",
                "path": "/infra/file/content",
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
                        "description": "编号"
                    },
                    {
                        "name": "outputStream",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "java.io.OutputStream"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "输出流"
                    },
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    }
                ],
                "operationCode": "writeContent",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "写出文件内容区间",
                "path": "/infra/file/content-range",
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
                        "description": "编号"
                    },
                    {
                        "name": "range",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "kotlin.ranges.LongRange"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "范围"
                    },
                    {
                        "name": "outputStream",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "java.io.OutputStream"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "输出流"
                    },
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    }
                ],
                "operationCode": "writeContentRange",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "删除文件",
                "path": "/infra/file/delete",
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
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "delete",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-20T21:38:00",
        "description": "上传、查询、读取和删除对象存储文件。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "fileApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);

