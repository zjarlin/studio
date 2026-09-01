-- 将既有巡检 REST 路由关联到实体元数据，传输实现仍由手写适配器提供。
WITH documented_routes(model_code, operation_codes, operations) AS (
    VALUES
      (
        'iotPatrolPoint',
        ARRAY['createPatrolPoint', 'upsertPatrolPoint'],
        $json$[
          {
            "operationCode":"createPatrolPoint",
            "name":"新增巡检点",
            "description":"新增巡检点，点位编号由服务端维护。",
            "path":"/iot/patrol-point/create",
            "method":"POST",
            "implementation":"EXISTING_REST",
            "requestBody":{"description":"填写巡检点业务数据。","schema":{"typeRef":{"modelCode":"iotPatrolPoint","dtoCode":""}}},
            "responseBody":{"description":"返回已保存的巡检点。","schema":{"typeRef":{"modelCode":"iotPatrolPoint","dtoCode":""}}}
          },
          {
            "operationCode":"upsertPatrolPoint",
            "name":"保存巡检点",
            "description":"有主键时更新巡检点，无主键时新增巡检点。",
            "path":"/iot/patrol-point/upsert",
            "method":"POST",
            "implementation":"EXISTING_REST",
            "requestBody":{"description":"填写要保存的巡检点业务数据。","schema":{"typeRef":{"modelCode":"iotPatrolPoint","dtoCode":""}}},
            "responseBody":{"description":"返回已保存的巡检点。","schema":{"typeRef":{"modelCode":"iotPatrolPoint","dtoCode":""}}}
          }
        ]$json$::JSONB
      ),
      (
        'iotPatrolRoute',
        ARRAY['createPatrolRoute', 'listPatrolRoutePoints', 'updatePatrolRoutePoints', 'upsertPatrolRoute'],
        $json$[
          {
            "operationCode":"createPatrolRoute",
            "name":"新增巡检路线",
            "description":"新增巡检路线，路线编号由服务端维护。",
            "path":"/iot/patrol-route/create",
            "method":"POST",
            "implementation":"EXISTING_REST",
            "requestBody":{"description":"填写巡检路线业务数据。","schema":{"typeRef":{"modelCode":"iotPatrolRoute","dtoCode":""}}},
            "responseBody":{"description":"返回已保存的巡检路线。","schema":{"typeRef":{"modelCode":"iotPatrolRoute","dtoCode":""}}}
          },
          {
            "operationCode":"listPatrolRoutePoints",
            "name":"查询路线巡检点",
            "description":"查询指定巡检路线关联的全部巡检点。",
            "path":"/iot/patrol-route/point/list",
            "method":"GET",
            "implementation":"EXISTING_REST",
            "parameters":[{"name":"routeId","location":"QUERY","required":true,"description":"巡检路线编号。","schema":{"type":"integer","format":"int64"}}],
            "responseBody":{"description":"返回路线关联的巡检点。","schema":{"type":"array","items":{"typeRef":{"modelCode":"iotPatrolPoint","dtoCode":""}}}}
          },
          {
            "operationCode":"updatePatrolRoutePoints",
            "name":"更新路线巡检点",
            "description":"替换指定巡检路线关联的巡检点。",
            "path":"/iot/patrol-route/point/update",
            "method":"PUT",
            "implementation":"EXISTING_REST",
            "requestBody":{
              "description":"填写巡检路线编号和替换后的巡检点编号。",
              "schema":{
                "type":"object",
                "required":["routeId","pointIds"],
                "properties":{
                  "routeId":{"type":"integer","format":"int64","description":"巡检路线编号。"},
                  "pointIds":{"type":"array","description":"巡检点编号。","items":{"type":"integer","format":"int64"}}
                }
              }
            },
            "responseBody":{"description":"是否更新成功。","schema":{"type":"boolean"}}
          },
          {
            "operationCode":"upsertPatrolRoute",
            "name":"保存巡检路线",
            "description":"有主键时更新巡检路线，无主键时新增巡检路线。",
            "path":"/iot/patrol-route/upsert",
            "method":"POST",
            "implementation":"EXISTING_REST",
            "requestBody":{"description":"填写要保存的巡检路线业务数据。","schema":{"typeRef":{"modelCode":"iotPatrolRoute","dtoCode":""}}},
            "responseBody":{"description":"返回已保存的巡检路线。","schema":{"typeRef":{"modelCode":"iotPatrolRoute","dtoCode":""}}}
          }
        ]$json$::JSONB
      ),
      (
        'iotPatrolTask',
        ARRAY['completePatrolTask', 'createPatrolTask', 'pagePatrolTasks', 'patrolTaskStatistics', 'startPatrolTask', 'upsertPatrolTask'],
        $json$[
          {
            "operationCode":"completePatrolTask",
            "name":"完成巡检任务",
            "description":"记录巡检结果并把巡检任务标记为已完成。",
            "path":"/iot/patrol-task/complete",
            "method":"PUT",
            "implementation":"EXISTING_REST",
            "requestBody":{"description":"填写任务编号和巡检结果。","schema":{"typeRef":{"modelCode":"iotPatrolTask","dtoCode":""}}},
            "responseBody":{"description":"是否完成成功。","schema":{"type":"boolean"}}
          },
          {
            "operationCode":"createPatrolTask",
            "name":"新增巡检任务",
            "description":"新增巡检任务，任务编号和初始状态由服务端维护。",
            "path":"/iot/patrol-task/create",
            "method":"POST",
            "implementation":"EXISTING_REST",
            "requestBody":{"description":"填写巡检任务业务数据。","schema":{"typeRef":{"modelCode":"iotPatrolTask","dtoCode":""}}},
            "responseBody":{"description":"返回已保存的巡检任务。","schema":{"typeRef":{"modelCode":"iotPatrolTask","dtoCode":""}}}
          },
          {
            "operationCode":"pagePatrolTasks",
            "name":"分页查询巡检任务",
            "description":"按关键词、关联对象、状态、处理人和创建时间分页查询巡检任务。",
            "path":"/iot/patrol-task/page",
            "method":"GET",
            "implementation":"EXISTING_REST",
            "parameters":[
              {"name":"keyword","location":"QUERY","description":"匹配任务编号、标题或位置。","schema":{"type":"string"}},
              {"name":"taskNo","location":"QUERY","description":"任务编号。","schema":{"type":"string"}},
              {"name":"title","location":"QUERY","description":"任务标题。","schema":{"type":"string"}},
              {"name":"projectId","location":"QUERY","description":"项目编号。","schema":{"type":"integer","format":"int64"}},
              {"name":"deviceId","location":"QUERY","description":"设备编号。","schema":{"type":"integer","format":"int64"}},
              {"name":"status","location":"QUERY","description":"巡检任务状态。","schema":{"type":"integer","format":"int32"}},
              {"name":"handlerId","location":"QUERY","description":"处理人编号。","schema":{"type":"integer","format":"int64"}},
              {"name":"handlerName","location":"QUERY","description":"处理人姓名。","schema":{"type":"string"}},
              {"name":"patrolRouteId","location":"QUERY","description":"巡检路线编号。","schema":{"type":"integer","format":"int64"}},
              {"name":"patrolPlanId","location":"QUERY","description":"巡检计划编号。","schema":{"type":"integer","format":"int64"}},
              {"name":"locationName","location":"QUERY","description":"巡检位置。","schema":{"type":"string"}},
              {"name":"createTime","location":"QUERY","description":"创建时间范围，依次传开始和结束时间。","schema":{"type":"array","items":{"type":"string","format":"date-time"}}},
              {"name":"pageNo","location":"QUERY","description":"页码，默认 1。","schema":{"type":"integer","format":"int32"}},
              {"name":"pageSize","location":"QUERY","description":"每页条数，默认 10；-1 表示返回全部。","schema":{"type":"integer","format":"int32"}}
            ],
            "responseBody":{
              "description":"返回巡检任务分页结果。",
              "schema":{
                "type":"object",
                "required":["list","total"],
                "properties":{
                  "list":{"type":"array","items":{"typeRef":{"modelCode":"iotPatrolTask","dtoCode":""}}},
                  "total":{"type":"integer","format":"int64"}
                }
              }
            }
          },
          {
            "operationCode":"patrolTaskStatistics",
            "name":"统计巡检任务",
            "description":"按项目、设备和创建时间统计当前访问租户的巡检任务状态。",
            "path":"/iot/patrol-task/statistics",
            "method":"GET",
            "implementation":"EXISTING_REST",
            "parameters":[
              {"name":"projectId","location":"QUERY","description":"项目编号。","schema":{"type":"integer","format":"int64"}},
              {"name":"deviceId","location":"QUERY","description":"设备编号。","schema":{"type":"integer","format":"int64"}},
              {"name":"createTime","location":"QUERY","description":"创建时间范围，依次传开始和结束时间。","schema":{"type":"array","items":{"type":"string","format":"date-time"}}}
            ],
            "responseBody":{
              "description":"返回总数和各状态数量。",
              "schema":{
                "type":"object",
                "required":["total","PENDING","PROCESSING","COMPLETED","OVERDUE","CANCELLED"],
                "properties":{
                  "total":{"type":"integer","format":"int64","description":"任务总数。"},
                  "PENDING":{"type":"integer","format":"int64","description":"待处理数量。"},
                  "PROCESSING":{"type":"integer","format":"int64","description":"处理中数量。"},
                  "COMPLETED":{"type":"integer","format":"int64","description":"已完成数量。"},
                  "OVERDUE":{"type":"integer","format":"int64","description":"已逾期数量。"},
                  "CANCELLED":{"type":"integer","format":"int64","description":"已取消数量。"}
                }
              }
            }
          },
          {
            "operationCode":"startPatrolTask",
            "name":"开始巡检任务",
            "description":"把巡检任务标记为处理中并补齐处理人。",
            "path":"/iot/patrol-task/start",
            "method":"PUT",
            "implementation":"EXISTING_REST",
            "parameters":[{"name":"id","location":"QUERY","required":true,"description":"巡检任务编号。","schema":{"type":"integer","format":"int64"}}],
            "responseBody":{"description":"是否开始成功。","schema":{"type":"boolean"}}
          },
          {
            "operationCode":"upsertPatrolTask",
            "name":"保存巡检任务",
            "description":"有主键时更新巡检任务，无主键时新增巡检任务。",
            "path":"/iot/patrol-task/upsert",
            "method":"POST",
            "implementation":"EXISTING_REST",
            "requestBody":{"description":"填写要保存的巡检任务业务数据。","schema":{"typeRef":{"modelCode":"iotPatrolTask","dtoCode":""}}},
            "responseBody":{"description":"返回已保存的巡检任务。","schema":{"typeRef":{"modelCode":"iotPatrolTask","dtoCode":""}}}
          }
        ]$json$::JSONB
      )
)
UPDATE lowcode_model model
SET route_config = jsonb_set(
    model.route_config,
    '{customOperations}',
    (
        SELECT jsonb_agg(operation ORDER BY operation ->> 'operationCode')
        FROM (
            SELECT operation
            FROM jsonb_array_elements(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
            WHERE NOT (operation ->> 'operationCode' = ANY(documented_routes.operation_codes))

            UNION ALL

            SELECT operation
            FROM jsonb_array_elements(documented_routes.operations) operation
        ) merged_operations
    ),
    true
)
FROM documented_routes
WHERE model.model_code = documented_routes.model_code;
