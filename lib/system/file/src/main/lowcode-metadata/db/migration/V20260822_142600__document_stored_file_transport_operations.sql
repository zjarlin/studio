-- 将文件传输接口纳入实体路由元数据，运行时仍由 StoredFileController 实现。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(operation ORDER BY operation ->> 'operationCode')
            FROM (
                SELECT operation
                FROM jsonb_array_elements(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
                WHERE operation ->> 'operationCode' NOT IN (
                    'deleteFile',
                    'getFileContent',
                    'getUploadProgress',
                    'observeUploadProgress',
                    'uploadFile',
                    'uploadFileWithId',
                    'uploadFolder',
                    'uploadStreamWithId'
                )

                UNION ALL

                SELECT operation
                FROM jsonb_array_elements(
                    $json$
                    [
                      {
                        "operationCode": "deleteFile",
                        "name": "删除文件",
                        "description": "删除文件元数据及对象存储内容。",
                        "path": "/infra/file/delete",
                        "method": "DELETE",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": true,
                        "parameters": [
                          {
                            "name": "id",
                            "location": "QUERY",
                            "required": true,
                            "description": "文件 ID。",
                            "schema": {"type": "integer", "format": "int64"}
                          }
                        ],
                        "responseBody": {
                          "description": "是否删除成功。",
                          "schema": {"type": "boolean"}
                        },
                        "responseEnvelope": true
                      },
                      {
                        "operationCode": "getFileContent",
                        "name": "读取文件内容",
                        "description": "读取公开文件内容，支持 HEAD、Range、ETag 和 Last-Modified。",
                        "path": "/infra/file/content/{id}",
                        "method": "GET",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": false,
                        "parameters": [
                          {
                            "name": "id",
                            "location": "PATH",
                            "required": true,
                            "description": "文件 ID。",
                            "schema": {"type": "integer", "format": "int64"}
                          },
                          {
                            "name": "Range",
                            "location": "HEADER",
                            "required": false,
                            "description": "可选字节范围。",
                            "schema": {"type": "string"}
                          },
                          {
                            "name": "If-Range",
                            "location": "HEADER",
                            "required": false,
                            "description": "范围请求使用的文件版本校验值。",
                            "schema": {"type": "string"}
                          },
                          {
                            "name": "If-None-Match",
                            "location": "HEADER",
                            "required": false,
                            "description": "ETag 缓存校验值。",
                            "schema": {"type": "string"}
                          },
                          {
                            "name": "If-Modified-Since",
                            "location": "HEADER",
                            "required": false,
                            "description": "最后修改时间缓存校验值。",
                            "schema": {"type": "string"}
                          }
                        ],
                        "responseBody": {
                          "contentType": "application/octet-stream",
                          "required": true,
                          "description": "文件二进制内容。",
                          "schema": {"type": "string", "format": "binary"}
                        },
                        "responseEnvelope": false
                      },
                      {
                        "operationCode": "getUploadProgress",
                        "name": "查询上传进度",
                        "description": "查询指定上传任务的最新进度快照。",
                        "path": "/infra/file/upload-progress",
                        "method": "GET",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": true,
                        "parameters": [
                          {
                            "name": "uploadId",
                            "location": "QUERY",
                            "required": true,
                            "description": "上传任务编号。",
                            "schema": {"type": "string"}
                          }
                        ],
                        "responseBody": {
                          "description": "上传进度快照。",
                          "schema": {"typeRef": {"dtoCode": "fileUploadProgressOutput"}}
                        },
                        "responseEnvelope": true
                      },
                      {
                        "operationCode": "observeUploadProgress",
                        "name": "订阅上传进度",
                        "description": "以 SSE progress 事件推送上传进度，发送终态后结束。",
                        "path": "/infra/file/upload-progress/stream",
                        "method": "GET",
                        "transport": "SSE",
                        "implementation": "EXISTING_REST",
                        "authenticated": true,
                        "parameters": [
                          {
                            "name": "uploadId",
                            "location": "QUERY",
                            "required": true,
                            "description": "上传任务编号。",
                            "schema": {"type": "string"}
                          }
                        ],
                        "responseBody": {
                          "contentType": "text/event-stream",
                          "required": true,
                          "description": "progress 事件中的上传进度。",
                          "schema": {"typeRef": {"dtoCode": "fileUploadProgressOutput"}}
                        },
                        "responseEnvelope": false
                      },
                      {
                        "operationCode": "uploadFile",
                        "name": "上传文件",
                        "description": "上传单个文件并返回统一内容接口的相对路径。",
                        "path": "/infra/file/upload",
                        "method": "POST",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": false,
                        "requestBody": {
                          "contentType": "multipart/form-data",
                          "required": true,
                          "description": "单文件上传表单。",
                          "schema": {
                            "type": "object",
                            "required": ["file"],
                            "properties": {
                              "file": {"type": "string", "format": "binary"},
                              "directory": {"type": "string"},
                              "keepOriginalName": {"type": "boolean"}
                            }
                          }
                        },
                        "responseBody": {
                          "description": "统一内容接口的相对路径。",
                          "schema": {"type": "string"}
                        },
                        "responseEnvelope": true
                      },
                      {
                        "operationCode": "uploadFileWithId",
                        "name": "上传文件并返回记录",
                        "description": "上传单个文件并返回文件记录。",
                        "path": "/infra/file/upload-with-id",
                        "method": "POST",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": false,
                        "requestBody": {
                          "contentType": "multipart/form-data",
                          "required": true,
                          "description": "单文件上传表单。",
                          "schema": {
                            "type": "object",
                            "required": ["file"],
                            "properties": {
                              "file": {"type": "string", "format": "binary"},
                              "directory": {"type": "string"},
                              "keepOriginalName": {"type": "boolean"}
                            }
                          }
                        },
                        "responseBody": {
                          "description": "已保存的文件记录。",
                          "schema": {"typeRef": {"modelCode": "storedFile", "dtoCode": ""}}
                        },
                        "responseEnvelope": true
                      },
                      {
                        "operationCode": "uploadFolder",
                        "name": "上传文件夹",
                        "description": "按相对路径批量上传文件夹中的文件。",
                        "path": "/infra/file/upload-folder",
                        "method": "POST",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": true,
                        "requestBody": {
                          "contentType": "multipart/form-data",
                          "required": true,
                          "description": "文件与相对路径按顺序一一对应。",
                          "schema": {
                            "type": "object",
                            "required": ["files", "relativePaths"],
                            "properties": {
                              "files": {
                                "type": "array",
                                "items": {"type": "string", "format": "binary"}
                              },
                              "relativePaths": {
                                "type": "array",
                                "items": {"type": "string"}
                              },
                              "directory": {"type": "string"},
                              "keepOriginalName": {"type": "boolean"}
                            }
                          }
                        },
                        "responseBody": {
                          "description": "上传后的文件逻辑路径列表。",
                          "schema": {
                            "type": "array",
                            "items": {"type": "string"}
                          }
                        },
                        "responseEnvelope": true
                      },
                      {
                        "operationCode": "uploadStreamWithId",
                        "name": "流式上传文件",
                        "description": "以原始请求体上传单个文件并记录进度。",
                        "path": "/infra/file/upload-stream-with-id",
                        "method": "POST",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": true,
                        "parameters": [
                          {
                            "name": "uploadId",
                            "location": "QUERY",
                            "required": true,
                            "description": "上传任务编号。",
                            "schema": {"type": "string"}
                          },
                          {
                            "name": "name",
                            "location": "QUERY",
                            "required": true,
                            "description": "文件名称。",
                            "schema": {"type": "string"}
                          },
                          {
                            "name": "size",
                            "location": "QUERY",
                            "required": true,
                            "description": "文件总字节数。",
                            "schema": {"type": "integer", "format": "int64"}
                          },
                          {
                            "name": "type",
                            "location": "QUERY",
                            "required": false,
                            "description": "文件 MIME 类型。",
                            "schema": {"type": "string"}
                          },
                          {
                            "name": "directory",
                            "location": "QUERY",
                            "required": false,
                            "description": "对象存储目录。",
                            "schema": {"type": "string"}
                          },
                          {
                            "name": "keepOriginalName",
                            "location": "QUERY",
                            "required": false,
                            "description": "是否保留原文件名。",
                            "schema": {"type": "boolean"}
                          }
                        ],
                        "requestBody": {
                          "contentType": "application/octet-stream",
                          "required": true,
                          "description": "文件原始字节。",
                          "schema": {"type": "string", "format": "binary"}
                        },
                        "responseBody": {
                          "description": "已保存的文件记录。",
                          "schema": {"typeRef": {"modelCode": "storedFile", "dtoCode": ""}}
                        },
                        "responseEnvelope": true
                      }
                    ]
                    $json$::JSONB
                ) operation
            ) merged_operations
        ),
        true
    ),
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-22 14:26:00'
WHERE model.model_code = 'storedFile';
