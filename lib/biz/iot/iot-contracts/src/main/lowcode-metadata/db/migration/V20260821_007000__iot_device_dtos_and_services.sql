WITH dto_data(id, dto_code, name, package_name, class_name, kind, visibility, fields, annotations, description) AS (
    VALUES
      (-202608210070001, 'deviceNodeTypeTreeOutput', '设备节点类型树输出', 'site.addzero.biz.iot.device', 'DeviceNodeTypeTreeOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"code","nullability":"NON_NULL","schema":{"type":"string","description":"设备分类类型编码。"}},
         {"name":"desc","nullability":"NON_NULL","schema":{"type":"string","description":"设备分类类型名称。"}},
         {"name":"categoryId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"对应设备分类编号。"},"defaultValue":{"kind":"NULL"}},
         {"name":"children","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"dtoCode":"deviceNodeTypeTreeOutput"}},"description":"下级节点类型。"},"defaultValue":{"kind":"EMPTY_LIST"}}
       ]$json$::jsonb, '[]'::jsonb, '设备供电拓扑节点类型树输出。'),
      (-202608210070002, 'iotDeviceCommandLogInput', '设备命令日志输入', 'site.addzero.biz.iot.command', 'IotDeviceCommandLogInput', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"deviceId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"设备编号。"}},
         {"name":"thingModelId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"物模型编号。"}},
         {"name":"protocolType","nullability":"NULLABLE","schema":{"type":"string","description":"协议类型。"}},
         {"name":"requestParams","nullability":"NULLABLE","schema":{"type":"string","description":"请求参数。"}},
         {"name":"success","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否成功。"}},
         {"name":"responseResult","nullability":"NULLABLE","schema":{"type":"string","description":"响应结果。"}},
         {"name":"errorMessage","nullability":"NULLABLE","schema":{"type":"string","description":"错误信息。"}}
       ]$json$::jsonb, '[]'::jsonb, '一次设备命令下发的日志内容。'),
      (-202608210070003, 'iotDeviceConfig', '设备协议连接配置', 'site.addzero.biz.iot.device', 'IotDeviceConfig', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"modbus","nullability":"NULLABLE","kotlinType":{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.ModbusConnectionConfig","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"modbus"}]}]},
         {"name":"s7","nullability":"NULLABLE","kotlinType":{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.S7ConnectionConfig","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"s7"}]}]}
       ]$json$::jsonb, '[]'::jsonb, '设备协议连接配置。'),
      (-202608210070004, 'modbusConnectionConfig', 'Modbus 连接配置', 'site.addzero.biz.iot.device', 'ModbusConnectionConfig', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"host","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"host"}]}]},
         {"name":"port","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"port"}]}]},
         {"name":"unitId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"unitId"}]}]},
         {"name":"baseAddress","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"baseAddress"}]}]}
       ]$json$::jsonb, '[]'::jsonb, 'Modbus TCP 连接参数。'),
      (-202608210070005, 's7ConnectionConfig', 'S7 连接配置', 'site.addzero.biz.iot.device', 'S7ConnectionConfig', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"ip","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"ip"}]}]},
         {"name":"port","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"port"}]}]},
         {"name":"plcType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"site.addzero.dictionary.translation.Dict","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"iot_s7_plc_type"}]},{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"plcType"}]}]}
       ]$json$::jsonb, '[]'::jsonb, 'S7 PLC 连接参数。'),
      (-202608210070006, 'iotDeviceDisplayConfig', '设备展示配置', 'site.addzero.biz.iot.device', 'IotDeviceDisplayConfig', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"twoDimensional","nullability":"NULLABLE","kotlinType":{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.IotDeviceDisplay2DConfig","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"threeDimensional","nullability":"NULLABLE","kotlinType":{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.IotDeviceDisplay3DConfig","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"extensions","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"tools.jackson.databind.JsonNode","arguments":[],"nullable":false}],"nullable":false},"defaultValue":{"kind":"EMPTY_MAP"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonAnyGetter","useSiteTarget":"GET","arguments":[]}]}
       ]$json$::jsonb,
       $json$[{"qualifiedName":"tools.jackson.databind.annotation.JsonDeserialize","arguments":[{"name":"using","kind":"CLASS","value":"site.addzero.biz.iot.device.IotDeviceDisplayConfigDeserializer"}]}]$json$::jsonb,
       '设备二维和三维展示配置。'),
      (-202608210070007, 'iotDeviceDisplay2dConfig', '设备二维展示配置', 'site.addzero.biz.iot.device', 'IotDeviceDisplay2DConfig', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"x","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"y","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"height","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"width","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}}
       ]$json$::jsonb, '[]'::jsonb, '设备二维展示配置。'),
      (-202608210070008, 'iotDeviceDisplay3dConfig', '设备三维展示配置', 'site.addzero.biz.iot.device', 'IotDeviceDisplay3DConfig', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"x","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"y","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"z","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"angle","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"moduleName","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}}
       ]$json$::jsonb, '[]'::jsonb, '设备三维展示配置。'),
      (-202608210070009, 'iotDeviceExcelCatalog', '设备 Excel 导入目录', 'site.addzero.biz.iot.device', 'IotDeviceExcelCatalog', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"categoriesByPath","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.entity.IotDeviceCategory","arguments":[],"nullable":false}],"nullable":false}],"nullable":false}},
         {"name":"productsByName","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.IotDeviceImportProduct","arguments":[],"nullable":false}],"nullable":false}],"nullable":false}},
         {"name":"dictionaries","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.platform.crud.CrudExcelDictionaryOption","arguments":[],"nullable":false}],"nullable":false}],"nullable":false}}
       ]$json$::jsonb, '[]'::jsonb, '设备 Excel 导入使用的目录快照。'),
      (-202608210070010, 'iotDeviceImportProduct', '设备导入产品', 'site.addzero.biz.iot.device', 'IotDeviceImportProduct', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"id","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"name","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"protocolType","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
       ]$json$::jsonb, '[]'::jsonb, '设备导入使用的产品快照。'),
      (-202608210070011, 'iotDeviceImportCompletedNotification', '设备导入完成通知', 'site.addzero.biz.iot.device', 'IotDeviceImportCompletedNotification', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"operatorUserId","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"tenantId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"importedDeviceCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"updateSupport","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Boolean","arguments":[],"nullable":false}}
       ]$json$::jsonb, '[]'::jsonb, '设备 Excel 导入成功后的通知事件。'),
      (-202608210070012, 'iotDeviceTopologyGraphOutput', '设备拓扑图输出', 'site.addzero.biz.iot.device', 'IotDeviceTopologyGraphOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"nodes","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"dtoCode":"iotDeviceTopologyNodeOutput"}},"description":"拓扑节点。"}},
         {"name":"relations","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"modelCode":"iotDeviceRelation","dtoCode":""}},"description":"拓扑关系。"}}
       ]$json$::jsonb, '[]'::jsonb, 'IoT 设备拓扑图输出。'),
      (-202608210070013, 'iotDeviceTopologyNodeOutput', '设备拓扑节点输出', 'site.addzero.biz.iot.device', 'IotDeviceTopologyNodeOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"device","nullability":"NON_NULL","schema":{"typeRef":{"modelCode":"iotDevice","dtoCode":""},"description":"当前设备。"}},
         {"name":"parentDevices","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"modelCode":"iotDevice","dtoCode":""}},"description":"上级设备。"}},
         {"name":"childrenDevices","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"modelCode":"iotDevice","dtoCode":""}},"description":"下级设备。"}}
       ]$json$::jsonb, '[]'::jsonb, 'IoT 设备拓扑节点输出。'),
      (-202608210070014, 'deviceTopologyNodeSaveInput', '设备拓扑节点保存输入', 'site.addzero.biz.iot.device', 'DeviceTopologyNodeSaveInput', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"rulePlanId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"deviceId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"categoryId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"nodeType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"deviceIds","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"name","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"pid","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"limitCurrent","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Double","arguments":[],"nullable":true}},
         {"name":"relation","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}}
       ]$json$::jsonb, '[]'::jsonb, '设备供电拓扑节点保存输入。'),
      (-202608210070015, 'fastTopologyInput', '快速拓扑输入', 'site.addzero.biz.iot.device', 'FastTopologyInput', 'INPUT', 'PUBLIC',
       $json$[{"name":"rulePlanId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"规则方案编号。"}}]$json$::jsonb,
       '[]'::jsonb, '快速创建设备供电拓扑输入。'),
      (-202608210070016, 'deviceTreeNodeOutput', '设备拓扑树节点输出', 'site.addzero.biz.iot.device', 'DeviceTreeNodeOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"string","description":"树节点编号。"}},
         {"name":"pid","nullability":"NULLABLE","schema":{"type":"string","description":"父树节点编号。"},"defaultValue":{"kind":"NULL"}},
         {"name":"name","nullability":"NON_NULL","schema":{"type":"string","description":"节点名称。"}},
         {"name":"deviceId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"实际设备编号。"}},
         {"name":"parentDeviceId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"父设备编号。"},"defaultValue":{"kind":"NULL"}},
         {"name":"categories","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"modelCode":"iotDeviceCategory","dtoCode":""}},"description":"设备分类。"},"defaultValue":{"kind":"EMPTY_LIST"}},
         {"name":"canDeleteFlag","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否允许删除。"}},
         {"name":"canAddRuleFlag","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否允许添加规则。"}},
         {"name":"selectable","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否可选。"},"defaultValue":{"kind":"BOOLEAN","value":"true"}},
         {"name":"deviceKey","nullability":"NULLABLE","schema":{"type":"string","description":"设备唯一标识。"},"defaultValue":{"kind":"NULL"}},
         {"name":"serialNumber","nullability":"NULLABLE","schema":{"type":"string","description":"设备序列号。"},"defaultValue":{"kind":"NULL"}},
         {"name":"deviceWorkStatus","nullability":"NULLABLE","schema":{"type":"string","description":"设备工作状态。"},"defaultValue":{"kind":"NULL"}},
         {"name":"limitCurrent","nullability":"NULLABLE","schema":{"type":"number","format":"double","description":"节点限值电流。"},"defaultValue":{"kind":"NULL"}},
         {"name":"address","nullability":"NULLABLE","schema":{"type":"string","description":"设备详细地址。"},"defaultValue":{"kind":"NULL"}},
         {"name":"breadcrumbs","nullability":"NON_NULL","schema":{"type":"array","items":{"type":"string"},"description":"名称面包屑。"}},
         {"name":"breadcrumbIds","nullability":"NON_NULL","schema":{"type":"array","items":{"type":"integer","format":"int64"},"description":"设备编号面包屑。"}},
         {"name":"children","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"dtoCode":"deviceTreeNodeOutput"}},"description":"子节点。"},"defaultValue":{"kind":"EMPTY_LIST"}}
       ]$json$::jsonb, '[]'::jsonb, '设备拓扑树节点输出。'),
      (-202608210070017, 'deviceTopologyTreeGraph', '设备拓扑树图', 'site.addzero.biz.iot.device', 'DeviceTopologyTreeGraph', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"devices","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.entity.IotDevice","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"relations","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.entity.IotDeviceRelation","arguments":[],"nullable":false}],"nullable":false}}
       ]$json$::jsonb, '[]'::jsonb, '拓扑树构建使用的实体图。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, dto_data.package_name, dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
    dto_data.annotations, ':lib:biz:iot', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-21 01:10:00', TIMESTAMP '2026-08-21 01:10:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind, visibility = EXCLUDED.visibility, source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode, excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields, annotations = EXCLUDED.annotations, target_module = EXCLUDED.target_module,
    status = EXCLUDED.status, version = EXCLUDED.version, description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

UPDATE lowcode_field field
SET kotlin_type = CASE field.field_code
        WHEN 'config' THEN 'site.addzero.biz.iot.device.generated.dto.IotDeviceConfig'
        WHEN 'displayConfig' THEN 'site.addzero.biz.iot.device.generated.dto.IotDeviceDisplayConfig'
        ELSE field.kotlin_type
    END,
    update_time = TIMESTAMP '2026-08-21 01:10:00'
FROM lowcode_model model
WHERE model.id = field.model_id
  AND model.model_code = 'iotDevice'
  AND field.field_code IN ('config', 'displayConfig');

WITH contract_data(id, contract_code, name, package_name, class_name, path, description, operations) AS (
    VALUES
      (-202608210071001, 'iotCatalogQuery', 'IoT 目录查询服务', 'site.addzero.biz.iot.product', 'IotCatalogQueryService', '/iot/catalog-domain', '产品、设备分类和地址目录查询。',
       $json$[
         {"operationCode":"findProductTree","name":"查询产品分类树","path":"/iot/catalog-domain/product-tree","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"keyword","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.product.generated.entity.IotProductCategory","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findDeviceCategoryTree","name":"查询设备分类树","path":"/iot/catalog-domain/device-category-tree","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"type","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"keyword","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.entity.IotDeviceCategory","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findPowerTopologyCategories","name":"查询供电拓扑分类","path":"/iot/catalog-domain/topology-categories","method":"GET","implementation":"SERVICE_ONLY","parameters":[],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.entity.IotDeviceCategory","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findPowerTopologyCategoryTypeTree","name":"查询供电拓扑节点类型树","path":"/iot/catalog-domain/topology-types","method":"GET","implementation":"SERVICE_ONLY","parameters":[],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceNodeTypeTreeOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findRecentDeviceAddresses","name":"查询最近设备地址","path":"/iot/catalog-domain/recent-addresses","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"type":"string"}}}}
       ]$json$::jsonb),
      (-202608210071002, 'iotDeviceCommandLogWrite', '设备命令日志写入服务', 'site.addzero.biz.iot.command', 'IotDeviceCommandLogService', '/iot/device-command-log-domain', '保存一次设备命令下发日志。',
       $json$[{"operationCode":"save","name":"保存设备命令日志","path":"/iot/device-command-log-domain/save","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotDeviceCommandLogInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.command.generated.entity.IotDeviceCommandLog","arguments":[],"nullable":false}}}}]$json$::jsonb),
      (-202608210071003, 'iotDeviceImportCompletionPublisher', '设备导入完成通知发布器', 'site.addzero.biz.iot.device', 'IotDeviceImportCompletionPublisher', '/iot/device-import-completion-domain', '发布设备导入完成通知。',
       $json$[{"operationCode":"publish","name":"发布设备导入完成通知","path":"/iot/device-import-completion-domain/publish","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"notification","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.IotDeviceImportCompletedNotification","arguments":[],"nullable":false}}}]}]$json$::jsonb),
      (-202608210071004, 'iotDeviceTopology', 'IoT 设备拓扑服务', 'site.addzero.biz.iot.device', 'IotDeviceTopologyService', '/iot/device-topology-domain', '设备拓扑查询和供电拓扑维护。',
       $json$[
         {"operationCode":"findTopology","name":"查询设备拓扑图","path":"/iot/device-topology-domain/graph","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"deviceId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"depth","location":"QUERY","required":false,"schema":{"type":"integer","format":"int32"}},{"name":"keyword","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"iotDeviceTopologyGraphOutput"}}}},
         {"operationCode":"findTopologyTree","name":"查询设备拓扑树","path":"/iot/device-topology-domain/tree","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"rulePlanId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"categoryType","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"selectParentMode","location":"QUERY","required":true,"schema":{"type":"boolean"}},{"name":"keyword","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"relation","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"saveTopologyNode","name":"保存拓扑节点","path":"/iot/device-topology-domain/save-node","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"editTopologyNode","name":"编辑拓扑节点","path":"/iot/device-topology-domain/edit-node","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"createFastTopology","name":"快速创建拓扑","path":"/iot/device-topology-domain/fast","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"fastTopologyInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"deleteTopologyNode","name":"删除拓扑节点","path":"/iot/device-topology-domain/delete-node","method":"DELETE","implementation":"SERVICE_ONLY","parameters":[{"name":"rulePlanId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"parentDeviceId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"deviceId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"relation","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput","arguments":[],"nullable":false}],"nullable":false}}}}
       ]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT
    contract_data.id, contract_data.contract_code, contract_data.name, contract_data.package_name,
    contract_data.class_name, contract_data.path, ':lib:biz:iot', 1, 1,
    contract_data.description, contract_data.operations,
    TIMESTAMP '2026-08-21 01:10:00', TIMESTAMP '2026-08-21 01:10:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    path = EXCLUDED.path, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description,
    operations = EXCLUDED.operations, update_time = EXCLUDED.update_time;

WITH additions(package_name, dto_codes, contract_codes) AS (
    VALUES
      ('site.addzero.biz.iot.product', ARRAY[]::text[], ARRAY['iotCatalogQuery']),
      ('site.addzero.biz.iot.command', ARRAY['iotDeviceCommandLogInput'], ARRAY['iotDeviceCommandLogWrite']),
      ('site.addzero.biz.iot.device', ARRAY[
          'deviceNodeTypeTreeOutput', 'iotDeviceConfig', 'modbusConnectionConfig', 's7ConnectionConfig',
          'iotDeviceDisplayConfig', 'iotDeviceDisplay2dConfig', 'iotDeviceDisplay3dConfig',
          'iotDeviceExcelCatalog', 'iotDeviceImportProduct', 'iotDeviceImportCompletedNotification',
          'iotDeviceTopologyGraphOutput', 'iotDeviceTopologyNodeOutput', 'deviceTopologyNodeSaveInput',
          'fastTopologyInput', 'deviceTreeNodeOutput', 'deviceTopologyTreeGraph'
       ], ARRAY['iotDeviceImportCompletionPublisher', 'iotDeviceTopology'])
), updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE WHEN additions.package_name IS NULL THEN feature.value ELSE feature.value || jsonb_build_object(
                'dtoCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                    SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                    UNION SELECT unnest(additions.dto_codes)
                ) codes), '[]'::jsonb),
                'contractCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                    SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                    UNION SELECT unnest(additions.contract_codes)
                ) codes), '[]'::jsonb)
            ) END ORDER BY feature.ordinality
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb))
        WITH ORDINALITY AS feature(value, ordinality)
    LEFT JOIN additions ON additions.package_name = feature.value ->> 'packageName'
        AND feature.value ->> 'targetModule' = ':lib:biz:iot'
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', updated.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 01:10:00'
FROM updated
WHERE updated.application_id = application.application_id;
