INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700005,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:11:20",
        "display_name": "物联网",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700005,
        "spec": {
            "kind": "BUSINESS",
            "dataScope": {
                "menuPathPrefixes": [
                    "/iot"
                ],
                "dictionaryTypePrefixes": [
                    "iot_"
                ]
            },
            "description": "设备、产品、物模型、告警和运维。",
            "scanPackage": "site.addzero.biz.iot",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero.biz.iot",
            "schemaVersion": 3,
            "runtimeDependencies": [
                "//studio/lib/iot/impl-iot-modbus",
                "//studio/lib/iot/impl-iot-s7",
                "//studio/lib/iot/impl-iot-sixin",
                "//studio/lib/iot/impl-iot-xunrao"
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
        "id": -202608221200035,
        "name": "工单模型",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "保养和维修共享的工单状态模型。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "workorder"
    },
    {
        "id": -202608221200034,
        "name": "阈值配置",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备指标阈值配置。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "threshold"
    },
    {
        "id": -202608221200033,
        "name": "物模型",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "可被多个产品和设备复用的属性、服务和事件物模型。",
        "update_time": "2026-08-25T11:00:00",
        "feature_code": "thing"
    },
    {
        "id": -202608221200032,
        "name": "统计看板",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "IoT 运行统计和看板聚合。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "stats"
    },
    {
        "id": -202608221200031,
        "name": "规则管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备规则和触发条件。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "rule"
    },
    {
        "id": -202608221200030,
        "name": "维修任务",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200029,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "维修任务、处理记录和任务通知。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "repair.task"
    },
    {
        "id": -202608221200029,
        "name": "维修管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "故障上报、维修任务和处理记录。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "repair"
    },
    {
        "id": -202608221200028,
        "name": "接入协议",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备接入协议配置。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "protocol"
    },
    {
        "id": -202608221200027,
        "name": "产品管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "IoT 产品和产品分类。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "product"
    },
    {
        "id": -202608221200026,
        "name": "故障预警",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备故障预测和预警处理。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "prediction"
    },
    {
        "id": -202608221200025,
        "name": "保养任务",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200024,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备保养任务和执行记录。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "maintenance.task"
    },
    {
        "id": -202608221200024,
        "name": "保养管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备保养计划和执行任务。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "maintenance"
    },
    {
        "id": -202608221200023,
        "name": "巡检任务",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200019,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "巡检任务查询、执行和状态流转。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "inspection.task"
    },
    {
        "id": -202608221200022,
        "name": "巡检路线",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200019,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "巡检路线和路线点位。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "inspection.route"
    },
    {
        "id": -202608221200021,
        "name": "巡检点位",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200019,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "巡检点位和设备检查位置。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "inspection.point"
    },
    {
        "id": -202608221200020,
        "name": "巡检计划",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200019,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "巡检计划和任务生成。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "inspection.plan"
    },
    {
        "id": -202608221200019,
        "name": "巡检管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "巡检点位、路线、计划和任务。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "inspection"
    },
    {
        "id": -202608221200018,
        "name": "设备事件",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备上报事件记录。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "event"
    },
    {
        "id": -202608221200017,
        "name": "设备管理",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备、分类和拓扑服务。",
        "update_time": "2026-08-26T10:02:00",
        "feature_code": "device"
    },
    {
        "id": -202608221200016,
        "name": "设备命令",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备命令下发记录。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "command"
    },
    {
        "id": -202608221200015,
        "name": "故障告警",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-22T12:00:00",
        "description": "设备故障告警、处理流程和告警导出。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "alarm"
    },
    {
        "id": -20260824164002,
        "name": "接入配置",
        "creator": null,
        "updater": null,
        "parent_id": -20260824164001,
        "library_id": -202608211700005,
        "create_time": "2026-08-24T16:40:00",
        "description": "节点连接配置与物模型协议映射。",
        "update_time": "2026-08-24T17:40:00",
        "feature_code": "driver.binding"
    },
    {
        "id": -20260824164001,
        "name": "设备接入",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700005,
        "create_time": "2026-08-24T16:40:00",
        "description": "通用物模型接入与专有编解码能力。",
        "update_time": "2026-08-24T17:40:00",
        "feature_code": "driver"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -20260824164012,
        "name": "IoT 物模型接入映射",
        "remark": "同一设备的不同物模型可以来自不同协议和连接。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "IotThingBinding",
        "feature_id": -20260824164002,
        "model_code": "iotThingBinding",
        "model_type": "ENTITY",
        "table_name": "iot_thing_binding",
        "create_time": "2026-08-24T16:40:00",
        "update_time": "2026-08-25T09:00:00",
        "route_config": {
            "path": "/iot/thing-binding",
            "className": "IotThingBinding",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "thingModel.id",
                "thingModel.identifier",
                "thingModel.name"
            ],
            "properties": [
            ],
            "description": "每个节点物模型独立选择连接、协议编解码能力和点位映射。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "customOperations": [
            ],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE",
                "SIMPLE_LIST",
                "LIST_BY_CONDITION"
            ]
        },
        "entity_config": {
            "baseModels": [
                "BASE_ENTITY",
                "TENANT",
                "DELETED",
                "STATUS"
            ]
        }
    },
    {
        "id": -20260824164011,
        "name": "IoT 设备接入配置",
        "remark": "通用 MQTT、HTTP 和 JSON 接入不需要 capability Provider。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotDriverBinding",
        "feature_id": -20260824164002,
        "model_code": "iotDriverBinding",
        "model_type": "ENTITY",
        "table_name": "iot_driver_binding",
        "create_time": "2026-08-24T16:40:00",
        "update_time": "2026-08-24T17:42:00",
        "route_config": {
            "path": "/iot/driver-binding",
            "className": "IotDriverBinding",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "节点连接与传输配置；专有编解码能力可选。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "customOperations": [
            ],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE",
                "SIMPLE_LIST",
                "LIST_BY_CONDITION"
            ]
        },
        "entity_config": {
            "baseModels": [
                "BASE_ENTITY",
                "TENANT",
                "DELETED",
                "STATUS"
            ]
        }
    },
    {
        "id": -2026081821001,
        "name": "IoT 工单",
        "remark": "保养、维修、巡检和故障上报的 Jimmer JOINED 继承根模型。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "IotWorkOrder",
        "feature_id": -202608221200035,
        "model_code": "iotWorkOrder",
        "model_type": "ENTITY",
        "table_name": "iot_work_order",
        "create_time": "2026-08-18T21:00:00",
        "update_time": "2026-08-22T09:40:00",
        "route_config": {
            "path": "/iot/work-order",
            "tree": null,
            "excel": null,
            "className": "IotWorkOrder",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.*",
                "deviceId"
            ],
            "properties": [
            ],
            "description": "IoT 工单统一查询入口。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "authenticated": true,
            "customOperations": [
            ],
            "enabledOperations": [
                "GET",
                "LIST_BY_CONDITION",
                "PAGE",
                "SIMPLE_LIST"
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY",
                "TENANT",
                "DELETED"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "inheritanceRoot": {
                "strategy": "JOINED",
                "instantiability": "ABSTRACT",
                "discriminatorField": "workOrderType",
                "joinedTableDissociateAction": "LAX"
            },
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081820402,
        "name": "IoT 告警配置",
        "remark": "由版本化元数据生成告警配置实体、关联和 CRUD。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "IotAlertConfig",
        "feature_id": -202608221200015,
        "model_code": "iotAlertConfig",
        "model_type": "ENTITY",
        "table_name": "iot_alert_config",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "route_config": {
            "path": "/iot/alert-config",
            "tree": null,
            "excel": null,
            "className": "IotAlertConfig",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "sceneRules.id",
                "sceneRules.name",
                "receiveUsers.id",
                "receiveUsers.nickname",
                "receiveUsers.realname",
                "receiveUsers.username"
            ],
            "properties": [
            ],
            "description": "场景规则触发告警时使用的级别、接收人和通知模板配置。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "customOperations": [
            ],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE",
                "SIMPLE_LIST",
                "LIST_BY_CONDITION"
            ]
        },
        "entity_config": {
            "baseModels": [
                "BASE_ENTITY",
                "TENANT",
                "DELETED",
                "STATUS"
            ]
        }
    },
    {
        "id": -2026081820401,
        "name": "IoT 场景联动规则",
        "remark": "由版本化元数据生成场景联动规则实体和 CRUD。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "IotSceneRule",
        "feature_id": -202608221200031,
        "model_code": "iotSceneRule",
        "model_type": "ENTITY",
        "table_name": "iot_scene_rule",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "route_config": {
            "path": "/iot/scene-rule",
            "tree": null,
            "excel": null,
            "className": "IotSceneRule",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "设备消息、定时任务与执行动作组成的场景联动规则。",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "customOperations": [
            ],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE",
                "SIMPLE_LIST",
                "LIST_BY_CONDITION"
            ]
        },
        "entity_config": {
            "baseModels": [
                "BASE_ENTITY",
                "TENANT",
                "DELETED",
                "STATUS"
            ]
        }
    },
    {
        "id": -2026081414901,
        "name": "IoT 维修任务详情",
        "remark": "实体源码由版本化低代码元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "IotRepairTaskRecord",
        "feature_id": -202608221200030,
        "model_code": "iotRepairTaskRecord",
        "model_type": "ENTITY",
        "table_name": "iot_repair_task_record",
        "create_time": "2026-08-14T14:59:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot-repair-task-record",
            "tree": null,
            "excel": null,
            "className": "IotRepairTaskRecord",
            "modelCode": "iotRepairTaskRecord",
            "aliasPaths": [
            ],
            "dtoSchemas": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "IoT 维修任务详情",
            "displayName": "IoT 维修任务详情",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "agentExposure": {
                "operations": {
                }
            },
            "authenticated": true,
            "discriminator": null,
            "customOperations": [
            ],
            "enabledOperations": [
                "LIST_BY_CONDITION",
                "GET",
                "PAGE",
                "SIMPLE_LIST"
            ],
            "generateController": true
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
            "inheritanceRoot": null,
            "fieldAnnotations": {
            },
            "microServiceName": null,
            "formulaProperties": [
            ],
            "relationOrderings": {
            },
            "inheritanceSubtype": null,
            "inheritedProperties": [
            ],
            "sourceQualifiedName": null,
            "transientProperties": [
            ],
            "inheritedRelationCodes": [
            ]
        }
    },
    {
        "id": -5021,
        "name": "IoT 阈值配置",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotThresholdConfig",
        "feature_id": -202608221200034,
        "model_code": "iotThresholdConfig",
        "model_type": "ENTITY",
        "table_name": "iot_threshold_config",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/threshold-config",
            "tree": null,
            "excel": null,
            "className": "IotThresholdConfig",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "deviceTypeDO.*",
                "deviceTypeDOId"
            ],
            "properties": [
                {
                    "name": "alertRuleName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "告警规则名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "cacle",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "description": "同比环比阈值。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceTypeDO",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "description": "应用阈值规则的设备",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceTypeDOId",
                    "type": "integer",
                    "format": "int64",
                    "required": true,
                    "description": "设备编号。",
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
                    "name": "warningLabel",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "告警标签。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "IoT 阈值配置。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "告警规则名称。",
                    "propertyName": "alertRuleName",
                    "parameterName": "alertRuleName",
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
                    "description": "设备编号。",
                    "propertyName": "deviceTypeDOId",
                    "parameterName": "deviceTypeDOId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "告警标签。",
                    "propertyName": "warningLabel",
                    "parameterName": "warningLabel",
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
        "id": -5020,
        "name": "IoT 物模型",
        "remark": "物模型是可复用定义；产品和设备通过中间表关联，节点的协议映射由 IotThingBinding 保存。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "IotThingModel",
        "feature_id": -202608221200033,
        "model_code": "iotThingModel",
        "model_type": "ENTITY",
        "table_name": "iot_thing_model",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/thing-model",
            "tree": null,
            "excel": null,
            "className": "IotThingModel",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "accessMode",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "访问模式。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_thing_model_access_mode"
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
                    "name": "dataType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "数据类型。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_thing_model_data_type"
                },
                {
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "description",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "功能描述。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "eventSpec",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "事件配置。",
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
                    "name": "identifier",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "功能标识。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "功能名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "product",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "所属产品。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "productId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "所属产品编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "propertySpec",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "属性配置。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "protocolSpec",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "协议配置。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "serviceSpec",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "服务配置。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "type",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "功能类型。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_thing_model_type"
                },
                {
                    "name": "unit",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "数据单位。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_thing_model_unit"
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
            "description": "可被多个产品和设备复用的属性、事件与服务定义。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "访问模式。",
                    "propertyName": "accessMode",
                    "parameterName": "accessMode",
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
                    "description": "数据类型。",
                    "propertyName": "dataType",
                    "parameterName": "dataType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "功能描述。",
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
                    "description": "功能标识。",
                    "propertyName": "identifier",
                    "parameterName": "identifier",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "功能名称。",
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
                    "description": "所属产品编号。",
                    "propertyName": "productId",
                    "parameterName": "productId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "功能类型。",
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
                    "description": "数据单位。",
                    "propertyName": "unit",
                    "parameterName": "unit",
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
        "id": -5019,
        "name": "IoT 规则引擎规则",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotRule",
        "feature_id": -202608221200031,
        "model_code": "iotRule",
        "model_type": "ENTITY",
        "table_name": "iot_rule_engine_rule",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/rule-engine",
            "tree": null,
            "excel": null,
            "className": "IotRule",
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
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "disableWhen",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "禁用表达式。",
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
                    "name": "remark",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "备注。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "ruleName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "规则名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "状态，0 为关闭，1 为开启。",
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
                    "name": "triggerWhen",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "description": "触发表达式。",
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
            "description": "IoT 规则引擎规则。",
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
                    "description": "备注。",
                    "propertyName": "remark",
                    "parameterName": "remark",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "规则名称。",
                    "propertyName": "ruleName",
                    "parameterName": "ruleName",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "状态，0 为关闭，1 为开启。",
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
        "id": -5018,
        "name": "IoT 维修任务",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotRepairTask",
        "feature_id": -202608221200030,
        "model_code": "iotRepairTask",
        "model_type": "ENTITY",
        "table_name": "iot_repair_task",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:00:00",
        "route_config": {
            "path": "/iot-repair-task",
            "tree": null,
            "excel": {
                "fileName": "RepairTaskDO.xls",
                "sheetName": "数据",
                "customExport": true,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "orderNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "工单号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceKey",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "faultLocation",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "故障位置。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "urgentStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "紧急状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "workOrderStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "任务状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "reporterWorkNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "报修人员。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "reporterMobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "保修人员联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "createTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "任务创建时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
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
                        "name": "version",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "乐观锁版本号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "workOrderStatus",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "任务状态编码。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_work_order_status"
                    }
                ],
                "importEnabled": true,
                "templateFileName": "RepairTaskDO导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "IotRepairTask",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.*",
                "deviceId",
                "malfunction.*",
                "malfunction.device.*",
                "malfunction.reportUser.*",
                "malfunctionId"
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
                    "description": "逻辑删除标记。",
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
                    "name": "latestRepairRecord",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "最新一条维修处理记录。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "malfunction",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "故障上报来源",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "malfunctionId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "故障上报编号。",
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
                    "name": "repairRecords",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "维修处理记录",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "taskStatus",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "任务状态编码。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_work_order_status"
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
                },
                {
                    "name": "version",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "乐观锁版本号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "IoT 维修任务。\n\n维修任务由维修人员认领处理，每次状态变化都会追加一条处理记录。",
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
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "故障上报编号。",
                    "propertyName": "malfunctionId",
                    "parameterName": "malfunctionId",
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
                    "description": "任务状态编码。",
                    "propertyName": "taskStatus",
                    "parameterName": "taskStatus",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "乐观锁版本号。",
                    "propertyName": "version",
                    "parameterName": "version",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
                "DELETE",
                "DELETE_LIST",
                "LIST_BY_CONDITION",
                "SIMPLE_LIST",
                "UPDATE",
                "UPSERT"
            ]
        },
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritanceSubtype": {
                "instantiability": "AUTO",
                "parentModelCode": "iotWorkOrder",
                "discriminatorValue": "REPAIR"
            },
            "inheritedProperties": [
            ],
            "transientProperties": [
                {
                    "label": "最新一条维修处理记录。",
                    "nullable": true,
                    "kotlinType": "site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord",
                    "description": "最新一条维修处理记录。",
                    "propertyCode": "latestRepairRecord"
                }
            ]
        }
    },
    {
        "id": -5017,
        "name": "IoT 故障上报",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotMalfunction",
        "feature_id": -202608221200029,
        "model_code": "iotMalfunction",
        "model_type": "ENTITY",
        "table_name": "iot_malfunction",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:00:00",
        "route_config": {
            "path": "/iot-malfunction",
            "tree": null,
            "excel": null,
            "className": "IotMalfunction",
            "modelCode": "iotMalfunction",
            "aliasPaths": [
            ],
            "dtoSchemas": [
            ],
            "fetchPaths": [
                "device.*",
                "deviceId",
                "reportUser.*"
            ],
            "properties": [
                {
                    "name": "createTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": null,
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "creator",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": null,
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "发生故障的设备。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "faultDescription",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "故障描述。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "faultLocation",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "故障位置。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "faultType",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "故障类型。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": "iot_failure_type",
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "id",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": null,
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "imageFileIds",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "上报图片文件编号 JSON。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "orderNo",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "维修工单号。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "repairTasks",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "本次故障上报生成的维修任务",
                    "arrayItemType": "object",
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "reportUser",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "上报人",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "reportingTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "上报时间。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "taskStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "由关联维修任务计算出的故障处理状态。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": "iot_malfunction_task_status",
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "tenantId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "租户编号。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": null,
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "updater",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": null,
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "urgentStatus",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "紧急状态。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": "iot_malfunction_urgent_status",
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                },
                {
                    "name": "videoFileIds",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "maxLength": null,
                    "enumValues": [
                    ],
                    "identifier": false,
                    "description": "上报视频文件编号 JSON。",
                    "arrayItemType": null,
                    "createWritable": true,
                    "dictionaryCode": null,
                    "updateWritable": true,
                    "referencePropertyName": null,
                    "referenceTargetModelCode": null
                }
            ],
            "description": "IoT 故障上报。\n\n设备发生故障后由用户上报，并自动创建一条维修任务。",
            "displayName": null,
            "queryFields": [
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "enumValues": [
                    ],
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
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "故障描述。",
                    "propertyName": "faultDescription",
                    "parameterName": "faultDescription",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "故障位置。",
                    "propertyName": "faultLocation",
                    "parameterName": "faultLocation",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "故障类型。",
                    "propertyName": "faultType",
                    "parameterName": "faultType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "上报图片文件编号 JSON。",
                    "propertyName": "imageFileIds",
                    "parameterName": "imageFileIds",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "维修工单号。",
                    "propertyName": "orderNo",
                    "parameterName": "orderNo",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "上报时间。",
                    "propertyName": "reportingTime",
                    "parameterName": "reportingTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "由关联维修任务计算出的故障处理状态。",
                    "propertyName": "taskStatus",
                    "parameterName": "taskStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "紧急状态。",
                    "propertyName": "urgentStatus",
                    "parameterName": "urgentStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "enumValues": [
                    ],
                    "stateCases": [
                    ],
                    "description": "上报视频文件编号 JSON。",
                    "propertyName": "videoFileIds",
                    "parameterName": "videoFileIds",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "agentExposure": {
                "operations": {
                }
            },
            "authenticated": true,
            "discriminator": null,
            "customOperations": [
            ],
            "enabledOperations": [
                "DELETE",
                "LIST_BY_CONDITION",
                "UPSERT",
                "DELETE_LIST",
                "UPDATE",
                "SIMPLE_LIST"
            ],
            "generateController": true
        },
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "inheritanceRoot": null,
            "fieldAnnotations": {
            },
            "microServiceName": null,
            "formulaProperties": [
            ],
            "relationOrderings": {
            },
            "inheritanceSubtype": {
                "instantiability": "AUTO",
                "parentModelCode": "iotWorkOrder",
                "discriminatorValue": "MALFUNCTION"
            },
            "inheritedProperties": [
            ],
            "sourceQualifiedName": null,
            "transientProperties": [
            ],
            "inheritedRelationCodes": [
            ]
        }
    },
    {
        "id": -5016,
        "name": "IoT 接入协议",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotProtocol",
        "feature_id": -202608221200028,
        "model_code": "iotProtocol",
        "model_type": "ENTITY",
        "table_name": "iot_protocol",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/protocol",
            "tree": null,
            "excel": null,
            "className": "IotProtocol",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
                {
                    "name": "config",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "协议描述或 JSON 配置。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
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
                    "description": "协议名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "protocolKey",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "协议解析码，驱动插件通过此码匹配协议。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "protocolType",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "接入协议类型。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_protocol_type"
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
            "description": "IoT 接入协议。\n\n产品和设备使用协议解析码匹配对应的驱动插件。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "协议描述或 JSON 配置。",
                    "propertyName": "config",
                    "parameterName": "config",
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
                    "description": "协议名称。",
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
                    "description": "协议解析码，驱动插件通过此码匹配协议。",
                    "propertyName": "protocolKey",
                    "parameterName": "protocolKey",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "接入协议类型。",
                    "propertyName": "protocolType",
                    "parameterName": "protocolType",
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
        "id": -5014,
        "name": "IoT 产品分类",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 10,
        "class_name": "IotProductCategory",
        "feature_id": -202608221200027,
        "model_code": "iotProductCategory",
        "model_type": "ENTITY",
        "table_name": "iot_product_category",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T09:15:00",
        "route_config": {
            "path": "/iot/product-category",
            "excel": null,
            "className": "IotProductCategory",
            "modelCode": "iotProductCategory",
            "aliasPaths": [
            ],
            "dtoSchemas": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "IoT 产品分类。",
            "displayName": null,
            "packageName": "",
            "queryFields": [
            ],
            "excludePaths": [
            ],
            "agentExposure": {
                "operations": {
                }
            },
            "authenticated": true,
            "defaultOrders": [
            ],
            "discriminator": null,
            "qualifiedName": "",
            "customOperations": [
            ],
            "enabledOperations": [
                "DELETE",
                "CREATE",
                "LIST_BY_CONDITION",
                "UPSERT",
                "DELETE_LIST",
                "GET",
                "PAGE",
                "UPDATE",
                "SIMPLE_LIST"
            ],
            "featurePackageName": "",
            "generateController": true
        },
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "NODE"
            ],
            "sourceMode": "GENERATED",
            "fieldAnnotations": {
            },
            "microServiceName": null,
            "formulaProperties": [
            ],
            "relationOrderings": {
            },
            "inheritedProperties": [
            ],
            "sourceQualifiedName": null,
            "transientProperties": [
            ]
        }
    },
    {
        "id": -5013,
        "name": "IoT 产品",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 7,
        "class_name": "IotProduct",
        "feature_id": -202608221200027,
        "model_code": "iotProduct",
        "model_type": "ENTITY",
        "table_name": "iot_product",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:00:00",
        "route_config": {
            "path": "/iot/product",
            "tree": null,
            "excel": {
                "fileName": "IotProductDO.xls",
                "sheetName": "数据",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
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
                        "name": "name",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "productKey",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品标识。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "manufacturer",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "生产厂家。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "model",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品型号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "icon",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品图标。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "description",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品描述。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "dataFormat",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "数据格式。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_data_format"
                    },
                    {
                        "name": "netType",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "设备联网方式。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_net_type"
                    },
                    {
                        "name": "authType",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "设备认证方式。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_validate_type"
                    },
                    {
                        "name": "config",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品配置。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "state",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "产品状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_product_status"
                    },
                    {
                        "name": "useScenarios",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "使用场景。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "image",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品图片。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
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
                        "name": "name",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "productKey",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品标识。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "manufacturer",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "生产厂家。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "model",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品型号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "icon",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品图标。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "description",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品描述。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "dataFormat",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "数据格式。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_data_format"
                    },
                    {
                        "name": "netType",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "设备联网方式。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_net_type"
                    },
                    {
                        "name": "authType",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "设备认证方式。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_validate_type"
                    },
                    {
                        "name": "config",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品配置。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "state",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "产品状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_product_status"
                    },
                    {
                        "name": "useScenarios",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "使用场景。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "image",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品图片。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "IotProductDO导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "IotProduct",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "category.id",
                "categoryId",
                "deviceCount",
                "devices.id",
                "project.id",
                "protocol.id",
                "protocolId",
                "thingModels.id"
            ],
            "properties": [
                {
                    "name": "authType",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "设备认证方式。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_validate_type"
                },
                {
                    "name": "category",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "产品分类",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "categoryId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "产品分类编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "config",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "产品配置。",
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
                    "name": "dataFormat",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "数据格式。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_data_format"
                },
                {
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "description",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "产品描述。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceCount",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "设备数量。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "devices",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "产品下的设备",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "driverBindStatus",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "驱动绑定状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_product_driver_bind_status"
                },
                {
                    "name": "icon",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "产品图标。",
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
                    "name": "image",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "产品图片。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "manufacturer",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "生产厂家。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "model",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "产品型号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "产品名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "netType",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "设备联网方式。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_net_type"
                },
                {
                    "name": "productKey",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "产品标识。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "project",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "所属项目",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "protocol",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "接入协议",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "protocolId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "接入协议编号。",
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
                    "name": "state",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "产品状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_product_status"
                },
                {
                    "name": "thingModels",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "产品物模型。",
                    "arrayItemType": "object",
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
                    "name": "useScenarios",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "使用场景。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "IoT 产品。",
            "queryFields": [
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备认证方式。",
                    "propertyName": "authType",
                    "parameterName": "authType",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品分类编号。",
                    "propertyName": "categoryId",
                    "parameterName": "categoryId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品配置。",
                    "propertyName": "config",
                    "parameterName": "config",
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
                    "description": "数据格式。",
                    "propertyName": "dataFormat",
                    "parameterName": "dataFormat",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品描述。",
                    "propertyName": "description",
                    "parameterName": "description",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备数量。",
                    "propertyName": "deviceCount",
                    "parameterName": "deviceCount",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "驱动绑定状态。",
                    "propertyName": "driverBindStatus",
                    "parameterName": "driverBindStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品图标。",
                    "propertyName": "icon",
                    "parameterName": "icon",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品图片。",
                    "propertyName": "image",
                    "parameterName": "image",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "生产厂家。",
                    "propertyName": "manufacturer",
                    "parameterName": "manufacturer",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品型号。",
                    "propertyName": "model",
                    "parameterName": "model",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品名称。",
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
                    "description": "设备联网方式。",
                    "propertyName": "netType",
                    "parameterName": "netType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "产品标识。",
                    "propertyName": "productKey",
                    "parameterName": "productKey",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "接入协议编号。",
                    "propertyName": "protocolId",
                    "parameterName": "protocolId",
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
                    "description": "产品状态。",
                    "propertyName": "state",
                    "parameterName": "state",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "使用场景。",
                    "propertyName": "useScenarios",
                    "parameterName": "useScenarios",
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
            "baseMode": "INHERITED",
            "baseModels": [
                "NODE",
                "CREATE_TIME",
                "UPDATE_TIME",
                "AUDIT",
                "DELETED",
                "DESCRIPTION",
                "REMARK"
            ],
            "sourceMode": "GENERATED",
            "microServiceName": null,
            "formulaProperties": [
                {
                    "kind": "KOTLIN",
                    "label": "设备数量",
                    "nullable": false,
                    "expression": "devices.size",
                    "kotlinType": "Int",
                    "description": "设备数量。",
                    "dependencies": [
                        "devices"
                    ],
                    "propertyCode": "deviceCount"
                }
            ],
            "inheritedProperties": [
            ],
            "transientProperties": [
                {
                    "label": "驱动绑定状态",
                    "nullable": true,
                    "kotlinType": "Int",
                    "description": "驱动绑定状态。",
                    "propertyCode": "driverBindStatus"
                }
            ]
        }
    },
    {
        "id": -5012,
        "name": "电力设备故障预测预警记录",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "PowerFaultPrediction",
        "feature_id": -202608221200026,
        "model_code": "powerFaultPrediction",
        "model_type": "ENTITY",
        "table_name": "ai_power_fault_prediction",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/ai/power/fault-prediction",
            "tree": null,
            "excel": {
                "fileName": "电力设备故障预警记录.xls",
                "sheetName": "故障预警",
                "customExport": true,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "predictionCode",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预警编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceId",
                        "type": "integer",
                        "format": "int64",
                        "required": false,
                        "description": "设备ID。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceKey",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "categoryNames",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionLevel",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预警等级。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionContent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预警信息描述。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "installLocation",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "安装位置。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processorName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processorMobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "预警时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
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
                        "name": "predictionCode",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "预警编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionLevel",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预警等级字典编码。",
                        "arrayItemType": null,
                        "dictionaryCode": "power_forecast_fault_level"
                    },
                    {
                        "name": "predictionStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预警状态：ACTIVE 生效中，CLOSED 已关闭，IGNORED 已忽略。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionType",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预警类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictedFaultType",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预测故障类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "riskScore",
                        "type": "number",
                        "format": "double",
                        "required": false,
                        "description": "风险分。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "confidence",
                        "type": "number",
                        "format": "double",
                        "required": false,
                        "description": "置信度。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "algorithmModel",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "算法模型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "algorithmVersion",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "算法版本。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "featureSummary",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "特征摘要。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "rawResultJson",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "算法原始预测结果 JSON。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionContent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预警内容。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "suggestion",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理建议。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "预测时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "expectedFaultTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "预计故障时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "predictionWindow",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "预测窗口。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理状态字典编码。",
                        "arrayItemType": null,
                        "dictionaryCode": "power_forecast_fault_operate_status"
                    },
                    {
                        "name": "processDescription",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理描述。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "处理时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "PowerFaultPrediction导入模板.xls",
                "templateSheetName": "故障预警"
            },
            "className": "PowerFaultPrediction",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.address",
                "device.categories.id",
                "device.categories.name",
                "device.deviceKey",
                "device.id",
                "device.name",
                "deviceId",
                "processor.id",
                "processor.mobile",
                "processor.nickname",
                "processor.realname",
                "processor.username",
                "processorId"
            ],
            "properties": [
                {
                    "name": "algorithmModel",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "算法模型。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "algorithmVersion",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "算法版本。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "confidence",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "置信度。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "关联 IoT 设备",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "关联 IoT 设备编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "expectedFaultTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "预计故障时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "featureSummary",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "特征摘要。",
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
                    "name": "predictedFaultType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "预测故障类型。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "predictionCode",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "预警编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "predictionContent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "预警内容。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "predictionLevel",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "预警等级字典编码。",
                    "arrayItemType": null,
                    "dictionaryCode": "power_forecast_fault_level"
                },
                {
                    "name": "predictionStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "预警状态：ACTIVE 生效中，CLOSED 已关闭，IGNORED 已忽略。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "predictionTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "预测时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "predictionType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "预警类型。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "predictionWindow",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "预测窗口。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processDescription",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理描述。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理状态字典编码。",
                    "arrayItemType": null,
                    "dictionaryCode": "power_forecast_fault_operate_status"
                },
                {
                    "name": "processTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "处理时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processor",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "处理人",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processorId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "处理人编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "rawResultJson",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "算法原始预测结果 JSON。",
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
                    "name": "riskScore",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "风险分。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "suggestion",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理建议。",
                    "arrayItemType": null,
                    "dictionaryCode": null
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
            "description": "电力设备故障预测预警记录。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "算法模型。",
                    "propertyName": "algorithmModel",
                    "parameterName": "algorithmModel",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "算法版本。",
                    "propertyName": "algorithmVersion",
                    "parameterName": "algorithmVersion",
                    "endParameterName": null
                },
                {
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "置信度。",
                    "propertyName": "confidence",
                    "parameterName": "confidence",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "关联 IoT 设备编号。",
                    "propertyName": "deviceId",
                    "parameterName": "deviceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预计故障时间。",
                    "propertyName": "expectedFaultTime",
                    "parameterName": "expectedFaultTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "特征摘要。",
                    "propertyName": "featureSummary",
                    "parameterName": "featureSummary",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预测故障类型。",
                    "propertyName": "predictedFaultType",
                    "parameterName": "predictedFaultType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预警编号。",
                    "propertyName": "predictionCode",
                    "parameterName": "predictionCode",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预警内容。",
                    "propertyName": "predictionContent",
                    "parameterName": "predictionContent",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预警等级字典编码。",
                    "propertyName": "predictionLevel",
                    "parameterName": "predictionLevel",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预警状态：ACTIVE 生效中，CLOSED 已关闭，IGNORED 已忽略。",
                    "propertyName": "predictionStatus",
                    "parameterName": "predictionStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预测时间。",
                    "propertyName": "predictionTime",
                    "parameterName": "predictionTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预警类型。",
                    "propertyName": "predictionType",
                    "parameterName": "predictionType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "预测窗口。",
                    "propertyName": "predictionWindow",
                    "parameterName": "predictionWindow",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理描述。",
                    "propertyName": "processDescription",
                    "parameterName": "processDescription",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理状态字典编码。",
                    "propertyName": "processStatus",
                    "parameterName": "processStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理时间。",
                    "propertyName": "processTime",
                    "parameterName": "processTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人编号。",
                    "propertyName": "processorId",
                    "parameterName": "processorId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "算法原始预测结果 JSON。",
                    "propertyName": "rawResultJson",
                    "parameterName": "rawResultJson",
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
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "风险分。",
                    "propertyName": "riskScore",
                    "parameterName": "riskScore",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理建议。",
                    "propertyName": "suggestion",
                    "parameterName": "suggestion",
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
        "id": -5011,
        "name": "IoT 保养任务",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotMaintenanceTask",
        "feature_id": -202608221200025,
        "model_code": "iotMaintenanceTask",
        "model_type": "ENTITY",
        "table_name": "iot_maintenance_task",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:00:00",
        "route_config": {
            "path": "/iot/maintenance-task",
            "tree": null,
            "excel": {
                "fileName": "MaintenanceTaskDO.xls",
                "sheetName": "数据",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "handlerName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人姓名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerMobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "plannedTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "计划保养时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "overdueTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "任务逾期时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "tools",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "所需工具与配件。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "standard",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "保养标准。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "notice",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "注意事项。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "orderNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "工单编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "taskStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "保养任务状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_work_order_status"
                    },
                    {
                        "name": "startTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "实际开始保养时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "completeTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "保养完成时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "maintenanceResult",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "保养结果。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "durationSeconds",
                        "type": "integer",
                        "format": "int64",
                        "required": false,
                        "description": "本次保养耗时，单位为秒。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "version",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "乐观锁版本号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人姓名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerMobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "plannedTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "计划保养时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "overdueTime",
                        "type": "string",
                        "format": "date-time",
                        "required": true,
                        "description": "任务逾期时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "tools",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "所需工具与配件。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "standard",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "保养标准。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "notice",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "注意事项。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "orderNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "工单编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "taskStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "保养任务状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_work_order_status"
                    },
                    {
                        "name": "startTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "实际开始保养时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "completeTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "保养完成时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "maintenanceResult",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "保养结果。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "durationSeconds",
                        "type": "integer",
                        "format": "int64",
                        "required": false,
                        "description": "本次保养耗时，单位为秒。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "MaintenanceTaskDO导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "IotMaintenanceTask",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "completedBy.*",
                "completedById",
                "device.*",
                "deviceId",
                "maintenancePlan.*",
                "maintenancePlan.device.*",
                "maintenancePlanId",
                "startedBy.*",
                "startedById"
            ],
            "properties": [
                {
                    "name": "completeTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "保养完成时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "completedBy",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "完成保养的用户",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "completedById",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "完成人编号。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "durationSeconds",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "本次保养耗时，单位为秒。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handleContent",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "本次实际执行的保养清单项。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "handlerMobile",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "负责人联系方式。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "负责人姓名。",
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
                    "name": "images",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "保养图片地址。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "itemChecklist",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "保养项目清单。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "maintenancePlan",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "所属保养计划",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "maintenancePlanId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "保养计划编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "maintenanceResult",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "保养结果。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "notice",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "注意事项。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "orderNo",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "工单编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "overdueTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "description": "任务逾期时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "plannedTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "description": "计划保养时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "standard",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "保养标准。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "startTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "实际开始保养时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "startedBy",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "实际开始保养的用户",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "startedById",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "开始人编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "taskStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "保养任务状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_work_order_status"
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
                    "name": "tools",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "所需工具与配件。",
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
                    "name": "version",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "乐观锁版本号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "videos",
                    "type": "array",
                    "format": null,
                    "required": false,
                    "description": "保养视频地址。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                }
            ],
            "description": "IoT 保养任务。\n\n保养任务由保养计划按周期生成，表示某一次具体需要执行的设备保养。",
            "queryFields": [
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养完成时间。",
                    "propertyName": "completeTime",
                    "parameterName": "completeTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "完成人编号。",
                    "propertyName": "completedById",
                    "parameterName": "completedById",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "本次保养耗时，单位为秒。",
                    "propertyName": "durationSeconds",
                    "parameterName": "durationSeconds",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "负责人联系方式。",
                    "propertyName": "handlerMobile",
                    "parameterName": "handlerMobile",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "负责人姓名。",
                    "propertyName": "handlerName",
                    "parameterName": "handlerName",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养计划编号。",
                    "propertyName": "maintenancePlanId",
                    "parameterName": "maintenancePlanId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养结果。",
                    "propertyName": "maintenanceResult",
                    "parameterName": "maintenanceResult",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "注意事项。",
                    "propertyName": "notice",
                    "parameterName": "notice",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "工单编号。",
                    "propertyName": "orderNo",
                    "parameterName": "orderNo",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "任务逾期时间。",
                    "propertyName": "overdueTime",
                    "parameterName": "overdueTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "计划保养时间。",
                    "propertyName": "plannedTime",
                    "parameterName": "plannedTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养标准。",
                    "propertyName": "standard",
                    "parameterName": "standard",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "实际开始保养时间。",
                    "propertyName": "startTime",
                    "parameterName": "startTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "开始人编号。",
                    "propertyName": "startedById",
                    "parameterName": "startedById",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养任务状态。",
                    "propertyName": "taskStatus",
                    "parameterName": "taskStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "所需工具与配件。",
                    "propertyName": "tools",
                    "parameterName": "tools",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "乐观锁版本号。",
                    "propertyName": "version",
                    "parameterName": "version",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
                "DELETE",
                "DELETE_LIST",
                "GET",
                "LIST_BY_CONDITION",
                "SIMPLE_LIST",
                "UPDATE"
            ]
        },
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritanceSubtype": {
                "instantiability": "AUTO",
                "parentModelCode": "iotWorkOrder",
                "discriminatorValue": "MAINTENANCE"
            },
            "inheritedProperties": [
            ],
            "transientProperties": [
            ]
        }
    },
    {
        "id": -5010,
        "name": "IoT 保养计划",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotMaintenancePlan",
        "feature_id": -202608221200024,
        "model_code": "iotMaintenancePlan",
        "model_type": "ENTITY",
        "table_name": "iot_maintenance_plan",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/maintenance-plan",
            "tree": null,
            "excel": null,
            "className": "IotMaintenancePlan",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.*",
                "deviceId"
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
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "需要保养的设备",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "设备编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerMobile",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "负责人联系方式。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "负责人姓名。",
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
                    "name": "itemChecklist",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "保养项目清单。",
                    "arrayItemType": "string",
                    "dictionaryCode": null
                },
                {
                    "name": "lastGenerateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "最后生成任务时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "maintenanceType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "保养类型。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_maintenance_type"
                },
                {
                    "name": "nextGenerateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "下次生成保养任务时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "notice",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "注意事项。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "periodDays",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "保养周期，单位为天。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "standard",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "保养标准。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "启用状态，0 关闭、1 开启。",
                    "arrayItemType": null,
                    "dictionaryCode": "common_status"
                },
                {
                    "name": "tasks",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "已生成的保养任务",
                    "arrayItemType": "object",
                    "dictionaryCode": null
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
                    "name": "tools",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "所需工具与配件。",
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
            "description": "IoT 保养计划。\n\n保养计划是设备保养业务的规则模板，用于维护周期、负责人、项目清单和保养要求。",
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
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备编号。",
                    "propertyName": "deviceId",
                    "parameterName": "deviceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "负责人联系方式。",
                    "propertyName": "handlerMobile",
                    "parameterName": "handlerMobile",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "负责人姓名。",
                    "propertyName": "handlerName",
                    "parameterName": "handlerName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "最后生成任务时间。",
                    "propertyName": "lastGenerateTime",
                    "parameterName": "lastGenerateTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养类型。",
                    "propertyName": "maintenanceType",
                    "parameterName": "maintenanceType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "下次生成保养任务时间。",
                    "propertyName": "nextGenerateTime",
                    "parameterName": "nextGenerateTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "注意事项。",
                    "propertyName": "notice",
                    "parameterName": "notice",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养周期，单位为天。",
                    "propertyName": "periodDays",
                    "parameterName": "periodDays",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "保养标准。",
                    "propertyName": "standard",
                    "parameterName": "standard",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "启用状态，0 关闭、1 开启。",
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
                    "description": "所需工具与配件。",
                    "propertyName": "tools",
                    "parameterName": "tools",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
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
        "id": -5009,
        "name": "IoT 巡检任务",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotPatrolTask",
        "feature_id": -202608221200023,
        "model_code": "iotPatrolTask",
        "model_type": "ENTITY",
        "table_name": "iot_patrol_task",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:00:00",
        "route_config": {
            "path": "/iot/patrol-task",
            "tree": null,
            "excel": null,
            "className": "IotPatrolTask",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.*",
                "deviceId",
                "patrolPlan.*",
                "patrolPlanId",
                "patrolPointIds",
                "patrolPoints.*",
                "patrolRoute.*",
                "patrolRouteId",
                "project.*",
                "projectId"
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
                    "name": "deadlineTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "截止时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "description",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "任务描述。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "设备。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "设备编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handleContent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理内容。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handleFileIds",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理文件编号 JSON。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handleTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "处理时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "处理人编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerMobile",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理人电话。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理人姓名。",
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
                    "name": "latitude",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "纬度。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "locationName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "当前位置名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "longitude",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "经度。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "patrolPlan",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "巡检计划",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "patrolPlanId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "巡检计划编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "patrolPointIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "本次任务巡检点编号。",
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "patrolPoints",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "本次任务需要巡检的点位",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "patrolRoute",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "巡检路线",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "patrolRouteId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "巡检路线编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "planTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "计划时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "project",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "项目",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "projectId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "项目编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "巡检任务状态。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "taskNo",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "巡检任务编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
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
                    "name": "title",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "巡检任务标题。",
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
            "description": "IoT 巡检任务。\n\n巡检任务是巡检计划的一次执行实例，独立承载巡检处理状态和处理结果。",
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
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "截止时间。",
                    "propertyName": "deadlineTime",
                    "parameterName": "deadlineTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "任务描述。",
                    "propertyName": "description",
                    "parameterName": "description",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备编号。",
                    "propertyName": "deviceId",
                    "parameterName": "deviceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理内容。",
                    "propertyName": "handleContent",
                    "parameterName": "handleContent",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理文件编号 JSON。",
                    "propertyName": "handleFileIds",
                    "parameterName": "handleFileIds",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理时间。",
                    "propertyName": "handleTime",
                    "parameterName": "handleTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人编号。",
                    "propertyName": "handlerId",
                    "parameterName": "handlerId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人电话。",
                    "propertyName": "handlerMobile",
                    "parameterName": "handlerMobile",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人姓名。",
                    "propertyName": "handlerName",
                    "parameterName": "handlerName",
                    "endParameterName": null
                },
                {
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "纬度。",
                    "propertyName": "latitude",
                    "parameterName": "latitude",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "当前位置名称。",
                    "propertyName": "locationName",
                    "parameterName": "locationName",
                    "endParameterName": null
                },
                {
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "经度。",
                    "propertyName": "longitude",
                    "parameterName": "longitude",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检计划编号。",
                    "propertyName": "patrolPlanId",
                    "parameterName": "patrolPlanId",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检路线编号。",
                    "propertyName": "patrolRouteId",
                    "parameterName": "patrolRouteId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "计划时间。",
                    "propertyName": "planTime",
                    "parameterName": "planTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "项目编号。",
                    "propertyName": "projectId",
                    "parameterName": "projectId",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检任务状态。",
                    "propertyName": "status",
                    "parameterName": "status",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检任务编号。",
                    "propertyName": "taskNo",
                    "parameterName": "taskNo",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检任务标题。",
                    "propertyName": "title",
                    "parameterName": "title",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "customOperations": [
                {
                    "name": "完成巡检任务",
                    "path": "/iot/patrol-task/complete",
                    "method": "PUT",
                    "description": "记录巡检结果并把巡检任务标记为已完成。",
                    "requestBody": {
                        "schema": {
                            "typeRef": {
                                "dtoCode": "",
                                "modelCode": "iotPatrolTask"
                            }
                        },
                        "description": "填写任务编号和巡检结果。"
                    },
                    "responseBody": {
                        "schema": {
                            "type": "boolean"
                        },
                        "description": "是否完成成功。"
                    },
                    "operationCode": "completePatrolTask",
                    "implementation": "EXISTING_REST"
                },
                {
                    "name": "统计巡检任务",
                    "path": "/iot/patrol-task/statistics",
                    "method": "GET",
                    "parameters": [
                        {
                            "name": "projectId",
                            "schema": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "location": "QUERY",
                            "description": "项目编号。"
                        },
                        {
                            "name": "deviceId",
                            "schema": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "location": "QUERY",
                            "description": "设备编号。"
                        },
                        {
                            "name": "createTime",
                            "schema": {
                                "type": "array",
                                "items": {
                                    "type": "string",
                                    "format": "date-time"
                                }
                            },
                            "location": "QUERY",
                            "description": "创建时间范围，依次传开始和结束时间。"
                        }
                    ],
                    "description": "按项目、设备和创建时间统计当前访问租户的巡检任务状态。",
                    "responseBody": {
                        "schema": {
                            "type": "object",
                            "required": [
                                "total",
                                "PENDING",
                                "PROCESSING",
                                "COMPLETED",
                                "OVERDUE",
                                "CANCELLED"
                            ],
                            "properties": {
                                "total": {
                                    "type": "integer",
                                    "format": "int64",
                                    "description": "任务总数。"
                                },
                                "OVERDUE": {
                                    "type": "integer",
                                    "format": "int64",
                                    "description": "已逾期数量。"
                                },
                                "PENDING": {
                                    "type": "integer",
                                    "format": "int64",
                                    "description": "待处理数量。"
                                },
                                "CANCELLED": {
                                    "type": "integer",
                                    "format": "int64",
                                    "description": "已取消数量。"
                                },
                                "COMPLETED": {
                                    "type": "integer",
                                    "format": "int64",
                                    "description": "已完成数量。"
                                },
                                "PROCESSING": {
                                    "type": "integer",
                                    "format": "int64",
                                    "description": "处理中数量。"
                                }
                            }
                        },
                        "description": "返回总数和各状态数量。"
                    },
                    "operationCode": "patrolTaskStatistics",
                    "implementation": "EXISTING_REST"
                },
                {
                    "name": "开始巡检任务",
                    "path": "/iot/patrol-task/start",
                    "method": "PUT",
                    "parameters": [
                        {
                            "name": "id",
                            "schema": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "巡检任务编号。"
                        }
                    ],
                    "description": "把巡检任务标记为处理中并补齐处理人。",
                    "responseBody": {
                        "schema": {
                            "type": "boolean"
                        },
                        "description": "是否开始成功。"
                    },
                    "operationCode": "startPatrolTask",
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
            "baseMode": "INHERITED",
            "baseModels": [
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritanceSubtype": {
                "instantiability": "AUTO",
                "parentModelCode": "iotWorkOrder",
                "discriminatorValue": "PATROL"
            },
            "inheritedProperties": [
            ],
            "transientProperties": [
            ]
        }
    },
    {
        "id": -5008,
        "name": "IoT 巡检路线",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotPatrolRoute",
        "feature_id": -202608221200022,
        "model_code": "iotPatrolRoute",
        "model_type": "ENTITY",
        "table_name": "iot_patrol_route",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/patrol-route",
            "tree": null,
            "excel": {
                "fileName": "巡检路线.xls",
                "sheetName": "数据",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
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
                        "description": "启用状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "common_status"
                    },
                    {
                        "name": "routeNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "路线编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "routeName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "路线名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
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
                        "description": "启用状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "common_status"
                    },
                    {
                        "name": "routeNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "路线编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "routeName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "路线名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "PatrolRouteDO导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "IotPatrolRoute",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "routePointIds",
                "routePoints.*"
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
                    "description": "逻辑删除标记。",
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
                    "name": "remark",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "备注。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "routeName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "路线名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "routeNo",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "路线编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "routePointIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "路线巡检点编号。",
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "routePoints",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "路线上的巡检点。",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "启用状态。",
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
            "description": "IoT 巡检路线。",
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
                    "description": "备注。",
                    "propertyName": "remark",
                    "parameterName": "remark",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "路线名称。",
                    "propertyName": "routeName",
                    "parameterName": "routeName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "路线编号。",
                    "propertyName": "routeNo",
                    "parameterName": "routeNo",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "启用状态。",
                    "propertyName": "status",
                    "parameterName": "status",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "customOperations": [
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
        "id": -5007,
        "name": "IoT 巡检点",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotPatrolPoint",
        "feature_id": -202608221200021,
        "model_code": "iotPatrolPoint",
        "model_type": "ENTITY",
        "table_name": "iot_patrol_point",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/patrol-point",
            "tree": null,
            "excel": null,
            "className": "IotPatrolPoint",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "routes.id"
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
                    "description": "逻辑删除标记。",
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
                    "name": "locationName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "巡检位置。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "pointName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "巡检点名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "pointNo",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "巡检点编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "pointType",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "巡检点类型。",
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
                    "name": "routes",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "关联的巡检路线",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "启用状态。",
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
            "description": "IoT 巡检点。\n\n巡检点是巡检的最小执行单元，可被多条巡检路线引用。",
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
                    "description": "巡检位置。",
                    "propertyName": "locationName",
                    "parameterName": "locationName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检点名称。",
                    "propertyName": "pointName",
                    "parameterName": "pointName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检点编号。",
                    "propertyName": "pointNo",
                    "parameterName": "pointNo",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检点类型。",
                    "propertyName": "pointType",
                    "parameterName": "pointType",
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
                    "description": "启用状态。",
                    "propertyName": "status",
                    "parameterName": "status",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "customOperations": [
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
        "id": -5006,
        "name": "IoT 巡检计划",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotPatrolPlan",
        "feature_id": -202608221200020,
        "model_code": "iotPatrolPlan",
        "model_type": "ENTITY",
        "table_name": "iot_patrol_plan",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/patrol-plan",
            "tree": null,
            "excel": {
                "fileName": "巡检计划.xls",
                "sheetName": "数据",
                "customExport": false,
                "customImport": false,
                "exportColumns": [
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
                        "description": "启用状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "common_status"
                    },
                    {
                        "name": "planNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "计划编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "planName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "计划名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "cycleType",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "巡检周期类型，day 日、week 周、month 月。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_patrol_plan_cycle_type"
                    },
                    {
                        "name": "cycleValue",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "周期配置。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "startDate",
                        "type": "string",
                        "format": "date",
                        "required": false,
                        "description": "巡检开始日期。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "endDate",
                        "type": "string",
                        "format": "date",
                        "required": false,
                        "description": "巡检结束日期。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "startTime",
                        "type": "string",
                        "format": "time",
                        "required": false,
                        "description": "巡检开始时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "endTime",
                        "type": "string",
                        "format": "time",
                        "required": false,
                        "description": "巡检结束时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "planTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "计划执行时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deadlineTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "截止时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerId",
                        "type": "integer",
                        "format": "int64",
                        "required": false,
                        "description": "处理人编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理人姓名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerMobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理人联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "lastGenerateTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "最后生成任务时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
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
                        "description": "启用状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "common_status"
                    },
                    {
                        "name": "planNo",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "计划编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "planName",
                        "type": "string",
                        "format": null,
                        "required": true,
                        "description": "计划名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "cycleType",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "巡检周期类型，day 日、week 周、month 月。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_patrol_plan_cycle_type"
                    },
                    {
                        "name": "cycleValue",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "周期配置。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "startDate",
                        "type": "string",
                        "format": "date",
                        "required": false,
                        "description": "巡检开始日期。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "endDate",
                        "type": "string",
                        "format": "date",
                        "required": false,
                        "description": "巡检结束日期。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "startTime",
                        "type": "string",
                        "format": "time",
                        "required": false,
                        "description": "巡检开始时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "endTime",
                        "type": "string",
                        "format": "time",
                        "required": false,
                        "description": "巡检结束时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "planTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "计划执行时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deadlineTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "截止时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerId",
                        "type": "integer",
                        "format": "int64",
                        "required": false,
                        "description": "处理人编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理人姓名。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "handlerMobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理人联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "lastGenerateTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "最后生成任务时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "PatrolPlanDO导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "IotPatrolPlan",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.*",
                "deviceId",
                "project.*",
                "projectId",
                "route.*",
                "routeId"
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
                    "name": "cycleType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "巡检周期类型，day 日、week 周、month 月。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_patrol_plan_cycle_type"
                },
                {
                    "name": "cycleValue",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "周期配置。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deadlineTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "截止时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "设备",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "设备编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "endDate",
                    "type": "string",
                    "format": "date",
                    "required": false,
                    "description": "巡检结束日期。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "endTime",
                    "type": "string",
                    "format": "time",
                    "required": false,
                    "description": "巡检结束时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "处理人编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerMobile",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理人联系方式。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "handlerName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理人姓名。",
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
                    "name": "lastGenerateTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "最后生成任务时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "planName",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "计划名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "planNo",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "计划编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "planTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "计划执行时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "project",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "项目",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "projectId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "项目编号。",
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
                    "name": "route",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "巡检路线",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "routeId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "巡检路线编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "startDate",
                    "type": "string",
                    "format": "date",
                    "required": false,
                    "description": "巡检开始日期。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "startTime",
                    "type": "string",
                    "format": "time",
                    "required": false,
                    "description": "巡检开始时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "启用状态。",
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
            "description": "IoT 巡检计划。\n\n设备产生巡检计划，计划指定巡检路线和点位，按周期生成巡检任务。",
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
                    "description": "巡检周期类型，day 日、week 周、month 月。",
                    "propertyName": "cycleType",
                    "parameterName": "cycleType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "周期配置。",
                    "propertyName": "cycleValue",
                    "parameterName": "cycleValue",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "截止时间。",
                    "propertyName": "deadlineTime",
                    "parameterName": "deadlineTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备编号。",
                    "propertyName": "deviceId",
                    "parameterName": "deviceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检结束日期。",
                    "propertyName": "endDate",
                    "parameterName": "endDate",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检结束时间。",
                    "propertyName": "endTime",
                    "parameterName": "endTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人编号。",
                    "propertyName": "handlerId",
                    "parameterName": "handlerId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人联系方式。",
                    "propertyName": "handlerMobile",
                    "parameterName": "handlerMobile",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人姓名。",
                    "propertyName": "handlerName",
                    "parameterName": "handlerName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "最后生成任务时间。",
                    "propertyName": "lastGenerateTime",
                    "parameterName": "lastGenerateTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "计划名称。",
                    "propertyName": "planName",
                    "parameterName": "planName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "计划编号。",
                    "propertyName": "planNo",
                    "parameterName": "planNo",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "计划执行时间。",
                    "propertyName": "planTime",
                    "parameterName": "planTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "项目编号。",
                    "propertyName": "projectId",
                    "parameterName": "projectId",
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
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检路线编号。",
                    "propertyName": "routeId",
                    "parameterName": "routeId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检开始日期。",
                    "propertyName": "startDate",
                    "parameterName": "startDate",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "巡检开始时间。",
                    "propertyName": "startTime",
                    "parameterName": "startTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "启用状态。",
                    "propertyName": "status",
                    "parameterName": "status",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "customOperations": [
                {
                    "name": "生成巡检任务",
                    "path": "/iot/patrol-plan/generate-task",
                    "method": "POST",
                    "transport": "HTTP",
                    "parameters": [
                        {
                            "name": "id",
                            "schema": {
                                "type": "integer",
                                "items": null,
                                "oneOf": [
                                ],
                                "format": "int64",
                                "typeRef": null,
                                "required": [
                                ],
                                "enumValues": [
                                ],
                                "properties": {
                                },
                                "description": null
                            },
                            "location": "QUERY",
                            "required": true,
                            "description": "巡检计划编号。"
                        }
                    ],
                    "callContext": false,
                    "description": "根据巡检计划立即生成一条巡检任务。",
                    "requestBody": null,
                    "responseBody": {
                        "schema": {
                            "type": "integer",
                            "items": null,
                            "oneOf": [
                            ],
                            "format": "int64",
                            "typeRef": null,
                            "required": [
                            ],
                            "enumValues": [
                            ],
                            "properties": {
                            },
                            "description": null
                        },
                        "required": true,
                        "contentType": "application/json",
                        "description": "返回生成的巡检任务编号。"
                    },
                    "authenticated": true,
                    "operationCode": "generatePatrolTask",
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
        "id": -5005,
        "name": "IoT 设备事件记录",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotDeviceEvent",
        "feature_id": -202608221200018,
        "model_code": "iotDeviceEvent",
        "model_type": "ENTITY",
        "table_name": "iot_device_event",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/device-event",
            "tree": null,
            "excel": null,
            "className": "IotDeviceEvent",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.id",
                "deviceId"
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
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "description",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "事件描述。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "关联设备",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "关联设备编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "eventContent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "事件内容。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "eventTime",
                    "type": "string",
                    "format": "date-time",
                    "required": true,
                    "description": "事件时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "eventType",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "事件类型。",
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
            "description": "IoT 设备事件记录。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "事件描述。",
                    "propertyName": "description",
                    "parameterName": "description",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "关联设备编号。",
                    "propertyName": "deviceId",
                    "parameterName": "deviceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "事件内容。",
                    "propertyName": "eventContent",
                    "parameterName": "eventContent",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "事件时间。",
                    "propertyName": "eventTime",
                    "parameterName": "eventTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "事件类型。",
                    "propertyName": "eventType",
                    "parameterName": "eventType",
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
        "id": -5003,
        "name": "IoT 设备分类",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 8,
        "class_name": "IotDeviceCategory",
        "feature_id": -202608221200017,
        "model_code": "iotDeviceCategory",
        "model_type": "ENTITY",
        "table_name": "iot_device_category",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T09:15:00",
        "route_config": {
            "path": "/iot/device-category",
            "excel": null,
            "className": "IotDeviceCategory",
            "aliasPaths": [
            ],
            "fetchPaths": [
            ],
            "properties": [
            ],
            "description": "IoT 设备分类。",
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
                "PAGE",
                "SIMPLE_LIST",
                "UPDATE",
                "UPSERT"
            ]
        },
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "NODE"
            ],
            "sourceMode": "GENERATED",
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -5002,
        "name": "IoT 设备",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 11,
        "class_name": "IotDevice",
        "feature_id": -202608221200017,
        "model_code": "iotDevice",
        "model_type": "ENTITY",
        "table_name": "iot_device",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-25T12:00:00",
        "route_config": {
            "path": "/iot/device",
            "tree": null,
            "excel": {
                "fileName": "Device.xls",
                "sheetName": "数据",
                "customExport": true,
                "customImport": true,
                "exportColumns": [
                    {
                        "name": "deviceKey",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备编码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "name",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "categoryNames",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "address",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "status",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备启用状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "keepaliveTime",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "心跳保活时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "productName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "所属产品。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "productModel",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "产品型号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
                    {
                        "name": "name",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceKey",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备唯一标识。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "status",
                        "type": "integer",
                        "format": "int32",
                        "required": true,
                        "description": "设备启用状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "common_status"
                    },
                    {
                        "name": "keepaliveTime",
                        "type": "integer",
                        "format": "int32",
                        "required": false,
                        "description": "心跳保活时间，单位为秒。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "address",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备详细地址。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "installDate",
                        "type": "string",
                        "format": "date",
                        "required": false,
                        "description": "安装日期。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "Device导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "IotDevice",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "allThingModels",
                "area.id",
                "categories.id",
                "categories.name",
                "categoryIds",
                "product.id",
                "product.model",
                "product.name",
                "product.protocol.id",
                "product.thingModels.*",
                "productId",
                "project.id",
                "thingModels.*"
            ],
            "properties": [
                {
                    "name": "activeTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "设备激活时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "address",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "设备详细地址。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "area",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "所属地区",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "categories",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "设备分类",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "categoryBreadcrumbs",
                    "type": "string",
                    "format": null,
                    "required": true,
                    "description": "设备分类面包屑。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "categoryIds",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "设备分类编号。",
                    "arrayItemType": "integer",
                    "dictionaryCode": null
                },
                {
                    "name": "childrenRelations",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "指向当前设备的关系",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "config",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "协议连接配置",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceKey",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "设备唯一标识。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "设备连接状态。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceThreeColor",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "设备三色灯状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_device_three_color"
                },
                {
                    "name": "deviceWorkStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "设备运行状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_device_work_status"
                },
                {
                    "name": "displayConfig",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "二维或三维展示配置",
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
                    "name": "image",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "图片地址。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "industryType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "所属行业。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "installDate",
                    "type": "string",
                    "format": "date",
                    "required": false,
                    "description": "安装日期。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "keepaliveTime",
                    "type": "integer",
                    "format": "int32",
                    "required": false,
                    "description": "心跳保活时间，单位为秒。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "latitude",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "纬度。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "longitude",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "经度。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "name",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "设备名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "offlineTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "最后离线时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "onlineTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "最后上线时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "parentRelations",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "从当前设备出发的关系",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "product",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "所属产品",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "productId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "所属产品编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "productThingModels",
                    "type": "array",
                    "format": null,
                    "required": true,
                    "description": "产品属性物模型。",
                    "arrayItemType": "object",
                    "dictionaryCode": null
                },
                {
                    "name": "project",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "所属项目",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "ratedCurrent",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "额定电流。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "rulePlanId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "天津规则方案作用域编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "serialNumber",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "设备序列号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "status",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "设备启用状态。",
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
                    "name": "thingValues",
                    "type": "object",
                    "format": null,
                    "required": true,
                    "description": "设备当前物模型属性值。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "topologyLimitCurrent",
                    "type": "number",
                    "format": "double",
                    "required": false,
                    "description": "供电拓扑节点限值电流。",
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
                    "name": "videoUrl",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "视频地址。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                }
            ],
            "description": "IoT 设备。",
            "queryFields": [
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备激活时间。",
                    "propertyName": "activeTime",
                    "parameterName": "activeTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备详细地址。",
                    "propertyName": "address",
                    "parameterName": "address",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备分类面包屑。",
                    "propertyName": "categoryBreadcrumbs",
                    "parameterName": "categoryBreadcrumbs",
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
                    "description": "设备唯一标识。",
                    "propertyName": "deviceKey",
                    "parameterName": "deviceKey",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备名称。",
                    "propertyName": "name",
                    "parameterName": "deviceName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备连接状态。",
                    "propertyName": "deviceStatus",
                    "parameterName": "deviceStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备三色灯状态。",
                    "propertyName": "deviceThreeColor",
                    "parameterName": "deviceThreeColor",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备运行状态。",
                    "propertyName": "deviceWorkStatus",
                    "parameterName": "deviceWorkStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "图片地址。",
                    "propertyName": "image",
                    "parameterName": "image",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "所属行业。",
                    "propertyName": "industryType",
                    "parameterName": "industryType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "安装日期。",
                    "propertyName": "installDate",
                    "parameterName": "installDate",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "心跳保活时间，单位为秒。",
                    "propertyName": "keepaliveTime",
                    "parameterName": "keepaliveTime",
                    "endParameterName": null
                },
                {
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "纬度。",
                    "propertyName": "latitude",
                    "parameterName": "latitude",
                    "endParameterName": null
                },
                {
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "经度。",
                    "propertyName": "longitude",
                    "parameterName": "longitude",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "最后离线时间。",
                    "propertyName": "offlineTime",
                    "parameterName": "offlineTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "最后上线时间。",
                    "propertyName": "onlineTime",
                    "parameterName": "onlineTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "所属产品编号。",
                    "propertyName": "productId",
                    "parameterName": "productId",
                    "endParameterName": null
                },
                {
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "额定电流。",
                    "propertyName": "ratedCurrent",
                    "parameterName": "ratedCurrent",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "天津规则方案作用域编号。",
                    "propertyName": "rulePlanId",
                    "parameterName": "rulePlanId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备序列号。",
                    "propertyName": "serialNumber",
                    "parameterName": "serialNumber",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int32",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "设备启用状态。",
                    "propertyName": "status",
                    "parameterName": "status",
                    "endParameterName": null
                },
                {
                    "type": "number",
                    "format": "double",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "供电拓扑节点限值电流。",
                    "propertyName": "topologyLimitCurrent",
                    "parameterName": "topologyLimitCurrent",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "视频地址。",
                    "propertyName": "videoUrl",
                    "parameterName": "videoUrl",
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
            "baseMode": "INHERITED",
            "baseModels": [
                "NODE",
                "CREATE_TIME",
                "UPDATE_TIME",
                "AUDIT",
                "DELETED",
                "STATUS"
            ],
            "sourceMode": "GENERATED",
            "microServiceName": null,
            "formulaProperties": [
                {
                    "kind": "KOTLIN",
                    "label": "全部有效物模型",
                    "nullable": false,
                    "expression": "site.addzero.biz.iot.thing.mergeThingModels(product?.thingModels.orEmpty(), thingModels)",
                    "kotlinType": "List<site.addzero.biz.iot.thing.generated.entity.IotThingModel>",
                    "description": "产品物模型与设备自有物模型的有效合并结果，设备定义覆盖产品同类型同标识定义。",
                    "dependencies": [
                        "product.thingModels.identifier",
                        "product.thingModels.type",
                        "thingModels.identifier",
                        "thingModels.type"
                    ],
                    "propertyCode": "allThingModels"
                }
            ],
            "inheritedProperties": [
            ],
            "transientProperties": [
                {
                    "label": "设备分类面包屑",
                    "nullable": false,
                    "kotlinType": "String",
                    "description": "设备分类面包屑。",
                    "propertyCode": "categoryBreadcrumbs"
                },
                {
                    "label": "设备当前物模型属性值",
                    "nullable": false,
                    "kotlinType": "Map<String, String?>",
                    "description": "设备当前物模型属性值。",
                    "propertyCode": "thingValues"
                },
                {
                    "label": "设备运行状态",
                    "nullable": true,
                    "kotlinType": "String",
                    "description": "设备运行状态。",
                    "propertyCode": "deviceWorkStatus"
                },
                {
                    "label": "设备三色灯状态",
                    "nullable": true,
                    "kotlinType": "String",
                    "description": "设备三色灯状态。",
                    "propertyCode": "deviceThreeColor"
                }
            ]
        }
    },
    {
        "id": -5001,
        "name": "IoT 设备命令下发日志",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotDeviceCommandLog",
        "feature_id": -202608221200016,
        "model_code": "iotDeviceCommandLog",
        "model_type": "ENTITY",
        "table_name": "iot_device_command",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/device-command-log",
            "tree": null,
            "excel": null,
            "className": "IotDeviceCommandLog",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "thingModel.description",
                "thingModel.id",
                "thingModel.identifier",
                "thingModel.name"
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
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "目标设备",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "errorMessage",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "错误信息。",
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
                    "name": "protocolType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "协议类型。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "requestParams",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "命令参数 JSON。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "responseResult",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "返回结果 JSON。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "success",
                    "type": "boolean",
                    "format": null,
                    "required": true,
                    "description": "是否下发成功。",
                    "arrayItemType": null,
                    "dictionaryCode": null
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
                    "name": "thingModel",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "目标物模型",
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
            "description": "IoT 设备命令下发日志。",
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
                    "description": "错误信息。",
                    "propertyName": "errorMessage",
                    "parameterName": "errorMessage",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "协议类型。",
                    "propertyName": "protocolType",
                    "parameterName": "protocolType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "命令参数 JSON。",
                    "propertyName": "requestParams",
                    "parameterName": "requestParams",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "返回结果 JSON。",
                    "propertyName": "responseResult",
                    "parameterName": "responseResult",
                    "endParameterName": null
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "是否下发成功。",
                    "propertyName": "success",
                    "parameterName": "success",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
                "thingModel.accessMode",
                "thingModel.createTime",
                "thingModel.creator",
                "thingModel.dataType",
                "thingModel.deleted",
                "thingModel.eventSpec",
                "thingModel.productId",
                "thingModel.propertySpec",
                "thingModel.protocolSpec",
                "thingModel.serviceSpec",
                "thingModel.type",
                "thingModel.unit",
                "thingModel.updateTime",
                "thingModel.updater"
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
        "id": -5000,
        "name": "IoT 设备故障告警记录",
        "remark": "由内置 Flyway 元数据初始化",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "IotFaultAlarm",
        "feature_id": -202608221200015,
        "model_code": "iotFaultAlarm",
        "model_type": "ENTITY",
        "table_name": "iot_fault_alarm",
        "create_time": "2026-08-07T00:00:00",
        "update_time": "2026-08-26T10:05:02",
        "route_config": {
            "path": "/iot/fault-alarm",
            "tree": null,
            "excel": {
                "fileName": "IoT故障告警记录.xls",
                "sheetName": "数据",
                "customExport": true,
                "customImport": false,
                "exportColumns": [
                    {
                        "name": "id",
                        "type": "integer",
                        "format": "int64",
                        "required": true,
                        "description": "告警编号。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceCode",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备编码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "deviceName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "categoryNames",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "设备分类。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "alarmLevel",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "告警等级。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "alarmContent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "告警信息描述。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "installLocation",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "安装位置。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processorName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processorMobile",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "负责人联系方式。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "alarmTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "告警上报时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "故障处理状态。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "exportEnabled": true,
                "importColumns": [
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
                        "name": "ruleCode",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "触发规则编码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "ruleName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "触发规则名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "alarmLevel",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "告警等级。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_fault_alarm_level"
                    },
                    {
                        "name": "alarmStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "告警状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_fault_alarm_status"
                    },
                    {
                        "name": "alarmType",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "告警类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "faultType",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "故障类型。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "triggerSource",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "触发来源。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_fault_alarm_trigger_source"
                    },
                    {
                        "name": "metricCode",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "指标编码。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "metricName",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "指标名称。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "metricValue",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "实时值。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "thresholdValue",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "阈值。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "alarmContent",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "告警内容。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "alarmTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "告警时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "recoverTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "恢复时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processStatus",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理状态。",
                        "arrayItemType": null,
                        "dictionaryCode": "iot_fault_alarm_process_status"
                    },
                    {
                        "name": "processDescription",
                        "type": "string",
                        "format": null,
                        "required": false,
                        "description": "处理描述。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    },
                    {
                        "name": "processTime",
                        "type": "string",
                        "format": "date-time",
                        "required": false,
                        "description": "处理时间。",
                        "arrayItemType": null,
                        "dictionaryCode": null
                    }
                ],
                "importEnabled": true,
                "templateFileName": "IotFaultAlarm导入模板.xls",
                "templateSheetName": "数据"
            },
            "className": "IotFaultAlarm",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "device.address",
                "device.categories.id",
                "device.deviceKey",
                "device.id",
                "device.name",
                "deviceId",
                "processor.id",
                "processor.mobile",
                "processor.nickname",
                "processor.realname",
                "processor.username",
                "processorId"
            ],
            "properties": [
                {
                    "name": "alarmContent",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "告警内容。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "alarmLevel",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "告警等级。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_fault_alarm_level"
                },
                {
                    "name": "alarmStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "告警状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_fault_alarm_status"
                },
                {
                    "name": "alarmTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "告警时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "alarmType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "告警类型。",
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
                    "name": "deleted",
                    "type": "integer",
                    "format": "int32",
                    "required": true,
                    "description": "逻辑删除标记。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "device",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "关联 IoT 设备",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "deviceId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "IoT 设备编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "faultType",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "故障类型。",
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
                    "name": "metricCode",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "指标编码。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "metricName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "指标名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "metricValue",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "实时值。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processDescription",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理描述。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processStatus",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "处理状态。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_fault_alarm_process_status"
                },
                {
                    "name": "processTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "处理时间。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processor",
                    "type": "object",
                    "format": null,
                    "required": false,
                    "description": "处理人",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "processorId",
                    "type": "integer",
                    "format": "int64",
                    "required": false,
                    "description": "处理人编号。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "recoverTime",
                    "type": "string",
                    "format": "date-time",
                    "required": false,
                    "description": "恢复时间。",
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
                    "name": "ruleCode",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "触发规则编码。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "ruleName",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "触发规则名称。",
                    "arrayItemType": null,
                    "dictionaryCode": null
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
                    "name": "thresholdValue",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "阈值。",
                    "arrayItemType": null,
                    "dictionaryCode": null
                },
                {
                    "name": "triggerSource",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "触发来源。",
                    "arrayItemType": null,
                    "dictionaryCode": "iot_fault_alarm_trigger_source"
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
            "description": "IoT 设备故障告警记录。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "告警内容。",
                    "propertyName": "alarmContent",
                    "parameterName": "alarmContent",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "告警等级。",
                    "propertyName": "alarmLevel",
                    "parameterName": "alarmLevel",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "告警状态。",
                    "propertyName": "alarmStatus",
                    "parameterName": "alarmStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "TIME_RANGE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "告警时间。",
                    "propertyName": "alarmTime",
                    "parameterName": "alarmTime",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "告警类型。",
                    "propertyName": "alarmType",
                    "parameterName": "alarmType",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "IoT 设备编号。",
                    "propertyName": "deviceId",
                    "parameterName": "deviceId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "故障类型。",
                    "propertyName": "faultType",
                    "parameterName": "faultType",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "指标编码。",
                    "propertyName": "metricCode",
                    "parameterName": "metricCode",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "指标名称。",
                    "propertyName": "metricName",
                    "parameterName": "metricName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "实时值。",
                    "propertyName": "metricValue",
                    "parameterName": "metricValue",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理描述。",
                    "propertyName": "processDescription",
                    "parameterName": "processDescription",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理状态。",
                    "propertyName": "processStatus",
                    "parameterName": "processStatus",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理时间。",
                    "propertyName": "processTime",
                    "parameterName": "processTime",
                    "endParameterName": null
                },
                {
                    "type": "integer",
                    "format": "int64",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "处理人编号。",
                    "propertyName": "processorId",
                    "parameterName": "processorId",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": "date-time",
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "恢复时间。",
                    "propertyName": "recoverTime",
                    "parameterName": "recoverTime",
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
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "触发规则编码。",
                    "propertyName": "ruleCode",
                    "parameterName": "ruleCode",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "触发规则名称。",
                    "propertyName": "ruleName",
                    "parameterName": "ruleName",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "阈值。",
                    "propertyName": "thresholdValue",
                    "parameterName": "thresholdValue",
                    "endParameterName": null
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "required": false,
                    "stateCases": [
                    ],
                    "description": "触发来源。",
                    "propertyName": "triggerSource",
                    "parameterName": "triggerSource",
                    "endParameterName": null
                }
            ],
            "excludePaths": [
            ],
            "enabledOperations": [
                "DELETE",
                "CREATE",
                "LIST_BY_CONDITION",
                "UPSERT",
                "DELETE_LIST",
                "GET",
                "UPDATE",
                "SIMPLE_LIST"
            ]
        },
        "entity_config": {
            "baseMode": "DEFAULT",
            "baseModels": [
                "BASE_ENTITY",
                "TENANT",
                "DELETED"
            ],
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
        "id": -20260824164101,
        "label": "所属节点",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164012,
        "order_no": 10,
        "required": true,
        "db_column": "owner_node_id",
        "dict_code": null,
        "field_code": "ownerNodeId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-24T16:40:00",
        "enum_storage": null,
        "form_control": "node-picker",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824174401,
        "label": "连接配置",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164012,
        "order_no": 12,
        "required": false,
        "db_column": "connection_binding_id",
        "dict_code": null,
        "field_code": "connectionBindingId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-24T17:44:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-24T17:44:00",
        "enum_storage": null,
        "form_control": "connection-binding-picker",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824164103,
        "label": "专有编解码能力（可选）",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164012,
        "order_no": 13,
        "required": false,
        "db_column": "capability_key",
        "dict_code": null,
        "field_code": "capabilityKey",
        "max_length": 100,
        "serialized": false,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-24T17:44:00",
        "enum_storage": null,
        "form_control": "codec-capability-select",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824164104,
        "label": "能力版本（可选）",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164012,
        "order_no": 14,
        "required": false,
        "db_column": "capability_version",
        "dict_code": null,
        "field_code": "capabilityVersion",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-24T17:44:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824164105,
        "label": "点位映射",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164012,
        "order_no": 15,
        "required": true,
        "db_column": "configuration",
        "dict_code": null,
        "field_code": "configuration",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "tools.jackson.databind.JsonNode",
        "natural_key": false,
        "update_time": "2026-08-24T17:44:00",
        "enum_storage": null,
        "form_control": "thing-binding-config",
        "form_visible": true,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824164106,
        "label": "所属节点",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164011,
        "order_no": 10,
        "required": true,
        "db_column": "owner_node_id",
        "dict_code": null,
        "field_code": "ownerNodeId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-24T16:40:00",
        "enum_storage": null,
        "form_control": "node-picker",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824164107,
        "label": "专有编解码能力（可选）",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164011,
        "order_no": 11,
        "required": false,
        "db_column": "capability_key",
        "dict_code": null,
        "field_code": "capabilityKey",
        "max_length": 100,
        "serialized": false,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-24T17:42:00",
        "enum_storage": null,
        "form_control": "codec-capability-select",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824164108,
        "label": "能力版本（可选）",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164011,
        "order_no": 12,
        "required": false,
        "db_column": "capability_version",
        "dict_code": null,
        "field_code": "capabilityVersion",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-24T17:42:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -20260824164109,
        "label": "连接配置",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -20260824164011,
        "order_no": 13,
        "required": true,
        "db_column": "configuration",
        "dict_code": null,
        "field_code": "configuration",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-24T16:40:00",
        "kotlin_type": "tools.jackson.databind.JsonNode",
        "natural_key": false,
        "update_time": "2026-08-24T16:40:00",
        "enum_storage": null,
        "form_control": "driver-config",
        "form_visible": true,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081821010,
        "label": "工单类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 1,
        "required": true,
        "db_column": "work_order_type",
        "dict_code": "iot_work_order_type",
        "field_code": "workOrderType",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-18T21:00:00",
        "kotlin_type": "site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderType",
        "natural_key": false,
        "update_time": "2026-08-19T02:02:00",
        "enum_storage": "NAME",
        "form_control": "select",
        "form_visible": false,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081902001,
        "label": "工单编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 2,
        "required": false,
        "db_column": "order_no",
        "dict_code": null,
        "field_code": "orderNo",
        "max_length": 255,
        "serialized": false,
        "create_time": "2026-08-19T02:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": false,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081902002,
        "label": "工单标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 3,
        "required": false,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": 500,
        "serialized": false,
        "create_time": "2026-08-19T02:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": false,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081902003,
        "label": "工单状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 4,
        "required": false,
        "db_column": "status",
        "dict_code": "iot_work_order_status",
        "field_code": "workOrderStatus",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-19T02:00:00",
        "kotlin_type": "site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus",
        "natural_key": false,
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": "ORDINAL",
        "form_control": "select",
        "form_visible": false,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820421,
        "label": "配置名称。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 10,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": 100,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820422,
        "label": "配置描述。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 11,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
        "max_length": 500,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820423,
        "label": "告警级别。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 12,
        "required": true,
        "db_column": "level",
        "dict_code": "iot_alert_level",
        "field_code": "level",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "select",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820424,
        "label": "接收方式。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 20,
        "required": true,
        "db_column": "receive_types",
        "dict_code": "iot_alert_receive_type",
        "field_code": "receiveTypes",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "List<Int>",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "multi-select",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820425,
        "label": "短信模板编码。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 21,
        "required": false,
        "db_column": "sms_template_code",
        "dict_code": null,
        "field_code": "smsTemplateCode",
        "max_length": 100,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820426,
        "label": "邮件模板编码。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 22,
        "required": false,
        "db_column": "mail_template_code",
        "dict_code": null,
        "field_code": "mailTemplateCode",
        "max_length": 100,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820427,
        "label": "站内信模板编码。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 23,
        "required": false,
        "db_column": "notify_template_code",
        "dict_code": null,
        "field_code": "notifyTemplateCode",
        "max_length": 100,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820428,
        "label": "规则名称。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 10,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": 50,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820429,
        "label": "规则描述。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 11,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
        "max_length": 200,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820430,
        "label": "最近触发时间。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 12,
        "required": false,
        "db_column": "last_trigger_time",
        "dict_code": null,
        "field_code": "lastTriggerTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-18T20:40:00",
        "enum_storage": null,
        "form_control": "datetime",
        "form_visible": false,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820431,
        "label": "触发器配置。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 20,
        "required": true,
        "db_column": "triggers",
        "dict_code": null,
        "field_code": "triggers",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "List<site.addzero.biz.iot.rule.generated.dto.IotSceneRuleTrigger>",
        "natural_key": false,
        "update_time": "2026-08-21T03:40:00",
        "enum_storage": null,
        "form_control": "json-editor",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081820432,
        "label": "执行动作配置。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 21,
        "required": true,
        "db_column": "actions",
        "dict_code": null,
        "field_code": "actions",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-18T20:40:00",
        "kotlin_type": "List<site.addzero.biz.iot.rule.generated.dto.IotSceneRuleAction>",
        "natural_key": false,
        "update_time": "2026-08-21T03:40:00",
        "enum_storage": null,
        "form_control": "json-editor",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090711410450505728,
        "label": "租户编号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 2,
        "required": false,
        "db_column": "tenant_id",
        "dict_code": null,
        "field_code": "tenantId",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:03:38.448905",
        "kotlin_type": "Long",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090711410576334848,
        "label": "备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 3,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:03:38.478328",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090711410643443712,
        "label": "处理状态编码",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 4,
        "required": false,
        "db_column": "status",
        "dict_code": "iot_work_order_status",
        "field_code": "status",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:03:38.494101",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090711410718941184,
        "label": "处理内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 5,
        "required": false,
        "db_column": "handle_content",
        "dict_code": null,
        "field_code": "handleContent",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:03:38.51207",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090711410802827264,
        "label": "处理文件编号 JSON",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 6,
        "required": false,
        "db_column": "handle_file_ids",
        "dict_code": null,
        "field_code": "handleFileIds",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:03:38.532746",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090711410869936128,
        "label": "维修图片 JSON 数组",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 7,
        "required": false,
        "db_column": "repair_images",
        "dict_code": null,
        "field_code": "repairImages",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:03:38.548671",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090711410937044992,
        "label": "处理时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 8,
        "required": false,
        "db_column": "handle_time",
        "dict_code": null,
        "field_code": "handleTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:03:38.565001",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700267,
        "label": "告警规则名称",
        "remark": "告警规则名称。",
        "creator": null,
        "updater": null,
        "model_id": -5021,
        "order_no": 1,
        "required": false,
        "db_column": "alert_rule_name",
        "dict_code": null,
        "field_code": "alertRuleName",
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
        "id": -700270,
        "label": "告警标签",
        "remark": "告警标签。",
        "creator": null,
        "updater": null,
        "model_id": -5021,
        "order_no": 4,
        "required": false,
        "db_column": "warning_label",
        "dict_code": null,
        "field_code": "warningLabel",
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
        "id": -2026081416401,
        "label": "同比环比阈值。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5021,
        "order_no": 20,
        "required": true,
        "db_column": "cacle",
        "dict_code": null,
        "field_code": "cacle",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T16:40:00",
        "kotlin_type": "site.addzero.biz.iot.threshold.generated.dto.IotThresholdCalculation",
        "natural_key": false,
        "update_time": "2026-08-21T03:40:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700271,
        "label": "访问模式",
        "remark": "访问模式。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 1,
        "required": false,
        "db_column": "access_mode",
        "dict_code": "iot_thing_model_access_mode",
        "field_code": "accessMode",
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
        "id": -700272,
        "label": "数据类型",
        "remark": "数据类型。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 2,
        "required": false,
        "db_column": "data_type",
        "dict_code": "iot_thing_model_data_type",
        "field_code": "dataType",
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
        "id": -700274,
        "label": "功能描述",
        "remark": "功能描述。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 4,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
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
        "id": -700275,
        "label": "功能标识",
        "remark": "功能标识。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 5,
        "required": true,
        "db_column": "identifier",
        "dict_code": null,
        "field_code": "identifier",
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
        "id": -700276,
        "label": "功能名称",
        "remark": "功能名称。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 6,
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
        "id": -700278,
        "label": "功能类型",
        "remark": "功能类型。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 8,
        "required": true,
        "db_column": "type",
        "dict_code": "iot_thing_model_type",
        "field_code": "type",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700279,
        "label": "数据单位",
        "remark": "数据单位。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 9,
        "required": false,
        "db_column": "unit",
        "dict_code": "iot_thing_model_unit",
        "field_code": "unit",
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
        "id": -2026081508001,
        "label": "协议配置。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 30,
        "required": false,
        "db_column": "protocol_spec",
        "dict_code": null,
        "field_code": "protocolSpec",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-15T08:00:00",
        "kotlin_type": "site.addzero.biz.iot.thing.generated.dto.IotThingProtocolSpec",
        "natural_key": false,
        "update_time": "2026-08-21T03:40:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081508002,
        "label": "事件配置。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 31,
        "required": false,
        "db_column": "event_spec",
        "dict_code": null,
        "field_code": "eventSpec",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-15T08:00:00",
        "kotlin_type": "site.addzero.biz.iot.thing.generated.dto.IotThingEventSpec",
        "natural_key": false,
        "update_time": "2026-08-22T12:30:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081508003,
        "label": "服务配置。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 32,
        "required": false,
        "db_column": "service_spec",
        "dict_code": null,
        "field_code": "serviceSpec",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-15T08:00:00",
        "kotlin_type": "site.addzero.biz.iot.thing.generated.dto.IotThingServiceSpec",
        "natural_key": false,
        "update_time": "2026-08-21T03:40:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081508004,
        "label": "属性配置。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 33,
        "required": false,
        "db_column": "property_spec",
        "dict_code": null,
        "field_code": "propertySpec",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-15T08:00:00",
        "kotlin_type": "site.addzero.biz.iot.thing.generated.dto.IotThingPropertySpec",
        "natural_key": false,
        "update_time": "2026-08-22T12:30:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700281,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5019,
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
        "id": -700282,
        "label": "规则名称",
        "remark": "规则名称。",
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 3,
        "required": true,
        "db_column": "rule_name",
        "dict_code": null,
        "field_code": "ruleName",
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
        "id": -700283,
        "label": "状态，0 为关闭，1 为开启",
        "remark": "状态，0 为关闭，1 为开启。",
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 4,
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
        "id": -700284,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 5,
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
        "id": -2026081416402,
        "label": "触发表达式。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 20,
        "required": true,
        "db_column": "trigger_when",
        "dict_code": null,
        "field_code": "triggerWhen",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T16:40:00",
        "kotlin_type": "site.addzero.biz.iot.rule.IotRuleExpression",
        "natural_key": false,
        "update_time": "2026-08-14T16:40:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081416403,
        "label": "禁用表达式。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 21,
        "required": false,
        "db_column": "disable_when",
        "dict_code": null,
        "field_code": "disableWhen",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T16:40:00",
        "kotlin_type": "site.addzero.biz.iot.rule.IotRuleExpression",
        "natural_key": false,
        "update_time": "2026-08-14T16:40:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700287,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5018,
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
        "id": -700290,
        "label": "乐观锁版本号",
        "remark": "乐观锁版本号。",
        "creator": null,
        "updater": null,
        "model_id": -5018,
        "order_no": 6,
        "required": true,
        "db_column": "version",
        "dict_code": null,
        "field_code": "version",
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
        "id": 2090714635421491200,
        "label": "故障描述",
        "remark": "故障描述。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 2,
        "required": false,
        "db_column": "fault_description",
        "dict_code": null,
        "field_code": "faultDescription",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:16:27.34159",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T16:16:27.341607",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090714635476017152,
        "label": "故障位置",
        "remark": "故障位置。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 3,
        "required": true,
        "db_column": "fault_location",
        "dict_code": null,
        "field_code": "faultLocation",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:16:27.354089",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T16:16:27.354101",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090714635522154496,
        "label": "故障类型",
        "remark": "故障类型。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 4,
        "required": true,
        "db_column": "fault_type",
        "dict_code": "iot_failure_type",
        "field_code": "faultType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:16:27.366029",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T16:16:27.366041",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090714635585069056,
        "label": "上报图片文件编号 JSON",
        "remark": "上报图片文件编号 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 5,
        "required": false,
        "db_column": "image_file_ids",
        "dict_code": null,
        "field_code": "imageFileIds",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:16:27.38077",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T16:16:27.380779",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090714635631206400,
        "label": "上报时间",
        "remark": "上报时间。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 7,
        "required": false,
        "db_column": "reporting_time",
        "dict_code": null,
        "field_code": "reportingTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:16:27.391702",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-21T16:16:27.391749",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090714635715092480,
        "label": "紧急状态",
        "remark": "紧急状态。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 10,
        "required": true,
        "db_column": "urgent_status",
        "dict_code": "iot_malfunction_urgent_status",
        "field_code": "urgentStatus",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:16:27.411068",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T16:16:27.41108",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090714635769618432,
        "label": "上报视频文件编号 JSON",
        "remark": "上报视频文件编号 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 11,
        "required": false,
        "db_column": "video_file_ids",
        "dict_code": null,
        "field_code": "videoFileIds",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T16:16:27.424897",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T16:16:27.42491",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700302,
        "label": "协议描述或 JSON 配置",
        "remark": "协议描述或 JSON 配置。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
        "order_no": 1,
        "required": false,
        "db_column": "config",
        "dict_code": null,
        "field_code": "config",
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
        "id": -700304,
        "label": "协议名称",
        "remark": "协议名称。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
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
        "id": -700305,
        "label": "协议解析码，驱动插件通过此码匹配协议",
        "remark": "协议解析码，驱动插件通过此码匹配协议。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
        "order_no": 4,
        "required": false,
        "db_column": "protocol_key",
        "dict_code": null,
        "field_code": "protocolKey",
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
        "id": -700306,
        "label": "接入协议类型",
        "remark": "接入协议类型。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
        "order_no": 5,
        "required": true,
        "db_column": "protocol_type",
        "dict_code": "iot_protocol_type",
        "field_code": "protocolType",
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
        "id": -700322,
        "label": "设备认证方式",
        "remark": "设备认证方式。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 1,
        "required": false,
        "db_column": "auth_type",
        "dict_code": "iot_validate_type",
        "field_code": "authType",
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
        "id": -700324,
        "label": "产品配置",
        "remark": "产品配置。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 3,
        "required": false,
        "db_column": "config",
        "dict_code": null,
        "field_code": "config",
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
        "id": -700325,
        "label": "数据格式",
        "remark": "数据格式。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 4,
        "required": false,
        "db_column": "data_format",
        "dict_code": "iot_data_format",
        "field_code": "dataFormat",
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
        "id": -700330,
        "label": "产品图标",
        "remark": "产品图标。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 9,
        "required": false,
        "db_column": "icon",
        "dict_code": null,
        "field_code": "icon",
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
        "id": -700331,
        "label": "产品图片",
        "remark": "产品图片。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 10,
        "required": false,
        "db_column": "image",
        "dict_code": null,
        "field_code": "image",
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
        "id": -700332,
        "label": "生产厂家",
        "remark": "生产厂家。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 11,
        "required": false,
        "db_column": "manufacturer",
        "dict_code": null,
        "field_code": "manufacturer",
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
        "id": -700333,
        "label": "产品型号",
        "remark": "产品型号。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 12,
        "required": false,
        "db_column": "model",
        "dict_code": null,
        "field_code": "model",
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
        "id": -700335,
        "label": "设备联网方式",
        "remark": "设备联网方式。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 14,
        "required": false,
        "db_column": "net_type",
        "dict_code": "iot_net_type",
        "field_code": "netType",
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
        "id": -700336,
        "label": "产品标识",
        "remark": "产品标识。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 15,
        "required": false,
        "db_column": "product_key",
        "dict_code": null,
        "field_code": "productKey",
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
        "id": -700339,
        "label": "产品状态",
        "remark": "产品状态。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 18,
        "required": false,
        "db_column": "state",
        "dict_code": "iot_product_status",
        "field_code": "state",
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
        "id": -700340,
        "label": "使用场景",
        "remark": "使用场景。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 19,
        "required": false,
        "db_column": "use_scenarios",
        "dict_code": null,
        "field_code": "useScenarios",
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
        "id": -700341,
        "label": "算法模型",
        "remark": "算法模型。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 1,
        "required": false,
        "db_column": "algorithm_model",
        "dict_code": null,
        "field_code": "algorithmModel",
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
        "id": -700342,
        "label": "算法版本",
        "remark": "算法版本。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 2,
        "required": false,
        "db_column": "algorithm_version",
        "dict_code": null,
        "field_code": "algorithmVersion",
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
        "id": -700343,
        "label": "置信度",
        "remark": "置信度。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 3,
        "required": false,
        "db_column": "confidence",
        "dict_code": null,
        "field_code": "confidence",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Double",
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
        "id": -700346,
        "label": "预计故障时间",
        "remark": "预计故障时间。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 6,
        "required": false,
        "db_column": "expected_fault_time",
        "dict_code": null,
        "field_code": "expectedFaultTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700347,
        "label": "特征摘要",
        "remark": "特征摘要。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 7,
        "required": false,
        "db_column": "feature_summary",
        "dict_code": null,
        "field_code": "featureSummary",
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
        "id": -700348,
        "label": "预测故障类型",
        "remark": "预测故障类型。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 8,
        "required": false,
        "db_column": "predicted_fault_type",
        "dict_code": null,
        "field_code": "predictedFaultType",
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
        "id": -700349,
        "label": "预警编号",
        "remark": "预警编号。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 9,
        "required": true,
        "db_column": "prediction_code",
        "dict_code": null,
        "field_code": "predictionCode",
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
        "id": -700350,
        "label": "预警内容",
        "remark": "预警内容。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 10,
        "required": false,
        "db_column": "prediction_content",
        "dict_code": null,
        "field_code": "predictionContent",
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
        "id": -700351,
        "label": "预警等级字典编码",
        "remark": "预警等级字典编码。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 11,
        "required": false,
        "db_column": "prediction_level",
        "dict_code": "power_forecast_fault_level",
        "field_code": "predictionLevel",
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
        "id": -700352,
        "label": "预警状态：ACTIVE 生效中，CLOSED 已关闭，IGNORED 已忽略",
        "remark": "预警状态：ACTIVE 生效中，CLOSED 已关闭，IGNORED 已忽略。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 12,
        "required": false,
        "db_column": "prediction_status",
        "dict_code": null,
        "field_code": "predictionStatus",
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
        "id": -700353,
        "label": "预测时间",
        "remark": "预测时间。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 13,
        "required": false,
        "db_column": "prediction_time",
        "dict_code": null,
        "field_code": "predictionTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700354,
        "label": "预警类型",
        "remark": "预警类型。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 14,
        "required": false,
        "db_column": "prediction_type",
        "dict_code": null,
        "field_code": "predictionType",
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
        "id": -700355,
        "label": "预测窗口",
        "remark": "预测窗口。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 15,
        "required": false,
        "db_column": "prediction_window",
        "dict_code": null,
        "field_code": "predictionWindow",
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
        "id": -700356,
        "label": "处理描述",
        "remark": "处理描述。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 16,
        "required": false,
        "db_column": "process_description",
        "dict_code": null,
        "field_code": "processDescription",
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
        "id": -700357,
        "label": "处理状态字典编码",
        "remark": "处理状态字典编码。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 17,
        "required": false,
        "db_column": "process_status",
        "dict_code": "power_forecast_fault_operate_status",
        "field_code": "processStatus",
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
        "id": -700358,
        "label": "处理时间",
        "remark": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 18,
        "required": false,
        "db_column": "process_time",
        "dict_code": null,
        "field_code": "processTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700360,
        "label": "算法原始预测结果 JSON",
        "remark": "算法原始预测结果 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 20,
        "required": false,
        "db_column": "raw_result_json",
        "dict_code": null,
        "field_code": "rawResultJson",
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
        "id": -700361,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 21,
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
        "id": -700362,
        "label": "风险分",
        "remark": "风险分。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 22,
        "required": false,
        "db_column": "risk_score",
        "dict_code": null,
        "field_code": "riskScore",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Double",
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
        "id": -700363,
        "label": "处理建议",
        "remark": "处理建议。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 23,
        "required": false,
        "db_column": "suggestion",
        "dict_code": null,
        "field_code": "suggestion",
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
        "id": -700364,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 24,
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
        "id": -700365,
        "label": "保养完成时间",
        "remark": "保养完成时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 1,
        "required": false,
        "db_column": "complete_time",
        "dict_code": null,
        "field_code": "completeTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700368,
        "label": "本次保养耗时，单位为秒",
        "remark": "本次保养耗时，单位为秒。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 4,
        "required": false,
        "db_column": "duration_seconds",
        "dict_code": null,
        "field_code": "durationSeconds",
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
        "id": -700369,
        "label": "负责人联系方式",
        "remark": "负责人联系方式。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 5,
        "required": false,
        "db_column": "handler_mobile",
        "dict_code": null,
        "field_code": "handlerMobile",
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
        "id": -700370,
        "label": "负责人姓名",
        "remark": "负责人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 6,
        "required": false,
        "db_column": "handler_name",
        "dict_code": null,
        "field_code": "handlerName",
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
        "id": -2026081400366,
        "label": "本次实际执行的保养清单项。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 8,
        "required": false,
        "db_column": "handle_content",
        "dict_code": null,
        "field_code": "handleContent",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700372,
        "label": "保养结果",
        "remark": "保养结果。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 8,
        "required": false,
        "db_column": "maintenance_result",
        "dict_code": null,
        "field_code": "maintenanceResult",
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
        "id": -700373,
        "label": "注意事项",
        "remark": "注意事项。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 9,
        "required": false,
        "db_column": "notice",
        "dict_code": null,
        "field_code": "notice",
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
        "id": -700375,
        "label": "任务逾期时间",
        "remark": "任务逾期时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 11,
        "required": true,
        "db_column": "overdue_time",
        "dict_code": null,
        "field_code": "overdueTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -2026081400369,
        "label": "保养图片地址。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 12,
        "required": false,
        "db_column": "images",
        "dict_code": null,
        "field_code": "images",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700376,
        "label": "计划保养时间",
        "remark": "计划保养时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 12,
        "required": true,
        "db_column": "planned_time",
        "dict_code": null,
        "field_code": "plannedTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -2026081400370,
        "label": "保养项目清单。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 13,
        "required": true,
        "db_column": "item_checklist",
        "dict_code": null,
        "field_code": "itemChecklist",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700377,
        "label": "保养标准",
        "remark": "保养标准。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 13,
        "required": false,
        "db_column": "standard",
        "dict_code": null,
        "field_code": "standard",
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
        "id": -700378,
        "label": "实际开始保养时间",
        "remark": "实际开始保养时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 14,
        "required": false,
        "db_column": "start_time",
        "dict_code": null,
        "field_code": "startTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700382,
        "label": "所需工具与配件",
        "remark": "所需工具与配件。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 18,
        "required": false,
        "db_column": "tools",
        "dict_code": null,
        "field_code": "tools",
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
        "id": -700383,
        "label": "乐观锁版本号",
        "remark": "乐观锁版本号。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 19,
        "required": true,
        "db_column": "version",
        "dict_code": null,
        "field_code": "version",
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
        "id": -2026081400382,
        "label": "保养视频地址。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 31,
        "required": false,
        "db_column": "videos",
        "dict_code": null,
        "field_code": "videos",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700386,
        "label": "负责人联系方式",
        "remark": "负责人联系方式。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 3,
        "required": false,
        "db_column": "handler_mobile",
        "dict_code": null,
        "field_code": "handlerMobile",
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
        "id": -700387,
        "label": "负责人姓名",
        "remark": "负责人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 4,
        "required": false,
        "db_column": "handler_name",
        "dict_code": null,
        "field_code": "handlerName",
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
        "id": -700388,
        "label": "最后生成任务时间",
        "remark": "最后生成任务时间。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 5,
        "required": false,
        "db_column": "last_generate_time",
        "dict_code": null,
        "field_code": "lastGenerateTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700389,
        "label": "保养类型",
        "remark": "保养类型。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 6,
        "required": false,
        "db_column": "maintenance_type",
        "dict_code": "iot_maintenance_type",
        "field_code": "maintenanceType",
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
        "id": -700390,
        "label": "下次生成保养任务时间",
        "remark": "下次生成保养任务时间。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 7,
        "required": false,
        "db_column": "next_generate_time",
        "dict_code": null,
        "field_code": "nextGenerateTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700391,
        "label": "注意事项",
        "remark": "注意事项。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 8,
        "required": false,
        "db_column": "notice",
        "dict_code": null,
        "field_code": "notice",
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
        "id": -2026081400386,
        "label": "保养项目清单。",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 9,
        "required": true,
        "db_column": "item_checklist",
        "dict_code": null,
        "field_code": "itemChecklist",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T09:00:00",
        "kotlin_type": "List<String>",
        "natural_key": false,
        "update_time": "2026-08-14T09:00:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700392,
        "label": "保养周期，单位为天",
        "remark": "保养周期，单位为天。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 9,
        "required": true,
        "db_column": "period_days",
        "dict_code": null,
        "field_code": "periodDays",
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
        "id": -700393,
        "label": "保养标准",
        "remark": "保养标准。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 10,
        "required": false,
        "db_column": "standard",
        "dict_code": null,
        "field_code": "standard",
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
        "id": -700394,
        "label": "启用状态，0 关闭、1 开启",
        "remark": "启用状态，0 关闭、1 开启。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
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
        "id": -700395,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 12,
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
        "id": -700396,
        "label": "所需工具与配件",
        "remark": "所需工具与配件。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 13,
        "required": false,
        "db_column": "tools",
        "dict_code": null,
        "field_code": "tools",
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
        "id": -700397,
        "label": "截止时间",
        "remark": "截止时间。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 1,
        "required": false,
        "db_column": "deadline_time",
        "dict_code": null,
        "field_code": "deadlineTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700399,
        "label": "任务描述",
        "remark": "任务描述。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 3,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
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
        "id": -700401,
        "label": "处理内容",
        "remark": "处理内容。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 5,
        "required": false,
        "db_column": "handle_content",
        "dict_code": null,
        "field_code": "handleContent",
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
        "id": -700402,
        "label": "处理文件编号 JSON",
        "remark": "处理文件编号 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 6,
        "required": false,
        "db_column": "handle_file_ids",
        "dict_code": null,
        "field_code": "handleFileIds",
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
        "id": -700403,
        "label": "处理时间",
        "remark": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 7,
        "required": false,
        "db_column": "handle_time",
        "dict_code": null,
        "field_code": "handleTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700404,
        "label": "处理人编号",
        "remark": "处理人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 8,
        "required": false,
        "db_column": "handler_id",
        "dict_code": null,
        "field_code": "handlerId",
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
        "id": -700405,
        "label": "处理人电话",
        "remark": "处理人电话。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 9,
        "required": false,
        "db_column": "handler_mobile",
        "dict_code": null,
        "field_code": "handlerMobile",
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
        "id": -700406,
        "label": "处理人姓名",
        "remark": "处理人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 10,
        "required": false,
        "db_column": "handler_name",
        "dict_code": null,
        "field_code": "handlerName",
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
        "id": -700407,
        "label": "纬度",
        "remark": "纬度。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 11,
        "required": false,
        "db_column": "latitude",
        "dict_code": null,
        "field_code": "latitude",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Double",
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
        "id": -700408,
        "label": "当前位置名称",
        "remark": "当前位置名称。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 12,
        "required": false,
        "db_column": "location_name",
        "dict_code": null,
        "field_code": "locationName",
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
        "id": -700409,
        "label": "经度",
        "remark": "经度。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 13,
        "required": false,
        "db_column": "longitude",
        "dict_code": null,
        "field_code": "longitude",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Double",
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
        "id": -700412,
        "label": "计划时间",
        "remark": "计划时间。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 16,
        "required": false,
        "db_column": "plan_time",
        "dict_code": null,
        "field_code": "planTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700419,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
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
        "id": -700420,
        "label": "路线名称",
        "remark": "路线名称。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 3,
        "required": true,
        "db_column": "route_name",
        "dict_code": null,
        "field_code": "routeName",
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
        "id": -700421,
        "label": "路线编号",
        "remark": "路线编号。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 4,
        "required": false,
        "db_column": "route_no",
        "dict_code": null,
        "field_code": "routeNo",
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
        "id": -700422,
        "label": "启用状态",
        "remark": "启用状态。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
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
        "default_value": "0",
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700423,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 6,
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
        "id": -700425,
        "label": "巡检位置",
        "remark": "巡检位置。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 2,
        "required": true,
        "db_column": "location_name",
        "dict_code": null,
        "field_code": "locationName",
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
        "id": -700426,
        "label": "巡检点名称",
        "remark": "巡检点名称。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 3,
        "required": true,
        "db_column": "point_name",
        "dict_code": null,
        "field_code": "pointName",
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
        "id": -700427,
        "label": "巡检点编号",
        "remark": "巡检点编号。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 4,
        "required": false,
        "db_column": "point_no",
        "dict_code": null,
        "field_code": "pointNo",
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
        "id": -700428,
        "label": "巡检点类型",
        "remark": "巡检点类型。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 5,
        "required": true,
        "db_column": "point_type",
        "dict_code": null,
        "field_code": "pointType",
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
        "id": -700429,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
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
        "id": -700430,
        "label": "启用状态",
        "remark": "启用状态。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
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
        "update_time": "2026-08-18T20:21:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": "0",
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700431,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 8,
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
        "id": -700432,
        "label": "计划周期",
        "remark": "巡检计划执行周期，可选日、周、月、季度或年度。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 1,
        "required": false,
        "db_column": "cycle_type",
        "dict_code": "iot_patrol_plan_cycle_type",
        "field_code": "cycleType",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:00:00",
        "enum_storage": null,
        "form_control": "select",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700433,
        "label": "周期配置",
        "remark": "周期配置。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 2,
        "required": false,
        "db_column": "cycle_value",
        "dict_code": null,
        "field_code": "cycleValue",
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
        "id": -700434,
        "label": "截止时间",
        "remark": "截止时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 3,
        "required": false,
        "db_column": "deadline_time",
        "dict_code": null,
        "field_code": "deadlineTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700437,
        "label": "巡检结束日期",
        "remark": "巡检结束日期。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 6,
        "required": false,
        "db_column": "end_date",
        "dict_code": null,
        "field_code": "endDate",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDate",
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
        "id": -700438,
        "label": "巡检结束时间",
        "remark": "巡检结束时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 7,
        "required": false,
        "db_column": "end_time",
        "dict_code": null,
        "field_code": "endTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalTime",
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
        "id": -700439,
        "label": "处理人编号",
        "remark": "处理人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 8,
        "required": false,
        "db_column": "handler_id",
        "dict_code": null,
        "field_code": "handlerId",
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
        "id": -700440,
        "label": "处理人联系方式",
        "remark": "处理人联系方式。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 9,
        "required": false,
        "db_column": "handler_mobile",
        "dict_code": null,
        "field_code": "handlerMobile",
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
        "id": -700441,
        "label": "处理人姓名",
        "remark": "处理人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 10,
        "required": false,
        "db_column": "handler_name",
        "dict_code": null,
        "field_code": "handlerName",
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
        "id": -700442,
        "label": "最后生成任务时间",
        "remark": "最后生成任务时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 11,
        "required": false,
        "db_column": "last_generate_time",
        "dict_code": null,
        "field_code": "lastGenerateTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700443,
        "label": "计划名称",
        "remark": "计划名称。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 12,
        "required": true,
        "db_column": "plan_name",
        "dict_code": null,
        "field_code": "planName",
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
        "id": -700444,
        "label": "计划编号",
        "remark": "计划编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 13,
        "required": false,
        "db_column": "plan_no",
        "dict_code": null,
        "field_code": "planNo",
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
        "id": -700445,
        "label": "计划执行时间",
        "remark": "计划执行时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 14,
        "required": false,
        "db_column": "plan_time",
        "dict_code": null,
        "field_code": "planTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700447,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 16,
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
        "id": -700449,
        "label": "巡检开始日期",
        "remark": "巡检开始日期。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 18,
        "required": false,
        "db_column": "start_date",
        "dict_code": null,
        "field_code": "startDate",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDate",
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
        "id": -700450,
        "label": "巡检开始时间",
        "remark": "巡检开始时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 19,
        "required": false,
        "db_column": "start_time",
        "dict_code": null,
        "field_code": "startTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalTime",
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
        "id": -700451,
        "label": "启用状态",
        "remark": "启用状态。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 20,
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
        "default_value": "0",
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700452,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 21,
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
        "id": -700454,
        "label": "事件描述",
        "remark": "事件描述。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 2,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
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
        "id": -700456,
        "label": "事件内容",
        "remark": "事件内容。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 4,
        "required": false,
        "db_column": "event_content",
        "dict_code": null,
        "field_code": "eventContent",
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
        "id": -700457,
        "label": "事件时间",
        "remark": "事件时间。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 5,
        "required": true,
        "db_column": "event_time",
        "dict_code": null,
        "field_code": "eventTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700458,
        "label": "事件类型",
        "remark": "事件类型。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 6,
        "required": true,
        "db_column": "event_type",
        "dict_code": null,
        "field_code": "eventType",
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
        "id": -700459,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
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
        "id": -700476,
        "label": "设备激活时间",
        "remark": "设备激活时间。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 1,
        "required": false,
        "db_column": "active_time",
        "dict_code": null,
        "field_code": "activeTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700477,
        "label": "设备详细地址",
        "remark": "设备详细地址。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 2,
        "required": false,
        "db_column": "address",
        "dict_code": null,
        "field_code": "address",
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
        "id": -700480,
        "label": "设备唯一标识",
        "remark": "设备唯一标识。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 5,
        "required": false,
        "db_column": "device_key",
        "dict_code": null,
        "field_code": "deviceKey",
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
        "id": -700481,
        "label": "设备连接状态",
        "remark": "设备连接状态。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 6,
        "required": false,
        "db_column": "device_status",
        "dict_code": null,
        "field_code": "deviceStatus",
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
        "id": -700484,
        "label": "图片地址",
        "remark": "图片地址。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 9,
        "required": false,
        "db_column": "image",
        "dict_code": null,
        "field_code": "image",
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
        "id": -700485,
        "label": "所属行业",
        "remark": "所属行业。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 10,
        "required": false,
        "db_column": "industry_type",
        "dict_code": null,
        "field_code": "industryType",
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
        "id": -700486,
        "label": "安装日期",
        "remark": "安装日期。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 11,
        "required": false,
        "db_column": "install_date",
        "dict_code": null,
        "field_code": "installDate",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDate",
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
        "id": -700487,
        "label": "心跳保活时间，单位为秒",
        "remark": "心跳保活时间，单位为秒。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 12,
        "required": false,
        "db_column": "keepalive_time",
        "dict_code": null,
        "field_code": "keepaliveTime",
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
        "id": -700488,
        "label": "纬度",
        "remark": "纬度。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 13,
        "required": false,
        "db_column": "latitude",
        "dict_code": null,
        "field_code": "latitude",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.math.BigDecimal",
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
        "id": -700489,
        "label": "经度",
        "remark": "经度。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 14,
        "required": false,
        "db_column": "longitude",
        "dict_code": null,
        "field_code": "longitude",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.math.BigDecimal",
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
        "id": -700491,
        "label": "最后离线时间",
        "remark": "最后离线时间。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 16,
        "required": false,
        "db_column": "offline_time",
        "dict_code": null,
        "field_code": "offlineTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700492,
        "label": "最后上线时间",
        "remark": "最后上线时间。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 17,
        "required": false,
        "db_column": "online_time",
        "dict_code": null,
        "field_code": "onlineTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700494,
        "label": "额定电流",
        "remark": "额定电流。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 19,
        "required": false,
        "db_column": "rated_current",
        "dict_code": null,
        "field_code": "ratedCurrent",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Double",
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
        "id": -700495,
        "label": "天津规则方案作用域编号",
        "remark": "天津规则方案作用域编号。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 20,
        "required": false,
        "db_column": "rule_plan_id",
        "dict_code": null,
        "field_code": "rulePlanId",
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
        "id": -700496,
        "label": "设备序列号",
        "remark": "设备序列号。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 21,
        "required": false,
        "db_column": "serial_number",
        "dict_code": null,
        "field_code": "serialNumber",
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
        "id": -700499,
        "label": "供电拓扑节点限值电流",
        "remark": "供电拓扑节点限值电流。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 24,
        "required": false,
        "db_column": "topology_limit_current",
        "dict_code": null,
        "field_code": "topologyLimitCurrent",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "Double",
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
        "id": -700500,
        "label": "视频地址",
        "remark": "视频地址。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 25,
        "required": false,
        "db_column": "video_url",
        "dict_code": null,
        "field_code": "videoUrl",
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
        "id": -2026081414929,
        "label": "协议连接配置",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 200,
        "required": false,
        "db_column": "config",
        "dict_code": null,
        "field_code": "config",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T14:59:00",
        "kotlin_type": "site.addzero.biz.iot.device.generated.dto.IotDeviceConfig",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081414930,
        "label": "二维或三维展示配置",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 201,
        "required": false,
        "db_column": "display_config",
        "dict_code": null,
        "field_code": "displayConfig",
        "max_length": null,
        "serialized": true,
        "create_time": "2026-08-14T14:59:00",
        "kotlin_type": "site.addzero.biz.iot.device.generated.dto.IotDeviceDisplayConfig",
        "natural_key": false,
        "update_time": "2026-08-25T12:00:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -700502,
        "label": "错误信息",
        "remark": "错误信息。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 2,
        "required": false,
        "db_column": "error_message",
        "dict_code": null,
        "field_code": "errorMessage",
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
        "id": -700503,
        "label": "协议类型",
        "remark": "协议类型。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 3,
        "required": false,
        "db_column": "protocol_type",
        "dict_code": null,
        "field_code": "protocolType",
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
        "id": -700504,
        "label": "命令参数 JSON",
        "remark": "命令参数 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 4,
        "required": false,
        "db_column": "request_params",
        "dict_code": null,
        "field_code": "requestParams",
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
        "id": -700505,
        "label": "返回结果 JSON",
        "remark": "返回结果 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 5,
        "required": false,
        "db_column": "response_result",
        "dict_code": null,
        "field_code": "responseResult",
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
        "id": -700506,
        "label": "是否下发成功",
        "remark": "是否下发成功。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 6,
        "required": true,
        "db_column": "success",
        "dict_code": null,
        "field_code": "success",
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
        "id": -700507,
        "label": "租户编号",
        "remark": "租户编号。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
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
        "id": -700508,
        "label": "告警内容",
        "remark": "告警内容。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 1,
        "required": false,
        "db_column": "alarm_content",
        "dict_code": null,
        "field_code": "alarmContent",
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
        "id": -700509,
        "label": "告警等级",
        "remark": "告警等级。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 2,
        "required": false,
        "db_column": "alarm_level",
        "dict_code": "iot_fault_alarm_level",
        "field_code": "alarmLevel",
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
        "id": -700510,
        "label": "告警状态",
        "remark": "告警状态。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 3,
        "required": false,
        "db_column": "alarm_status",
        "dict_code": "iot_fault_alarm_status",
        "field_code": "alarmStatus",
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
        "id": -700511,
        "label": "告警时间",
        "remark": "告警时间。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 4,
        "required": false,
        "db_column": "alarm_time",
        "dict_code": null,
        "field_code": "alarmTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700512,
        "label": "告警类型",
        "remark": "告警类型。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 5,
        "required": false,
        "db_column": "alarm_type",
        "dict_code": null,
        "field_code": "alarmType",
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
        "id": -700515,
        "label": "故障类型",
        "remark": "故障类型。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 8,
        "required": false,
        "db_column": "fault_type",
        "dict_code": null,
        "field_code": "faultType",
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
        "id": -700516,
        "label": "指标编码",
        "remark": "指标编码。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 9,
        "required": false,
        "db_column": "metric_code",
        "dict_code": null,
        "field_code": "metricCode",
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
        "id": -700517,
        "label": "指标名称",
        "remark": "指标名称。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 10,
        "required": false,
        "db_column": "metric_name",
        "dict_code": null,
        "field_code": "metricName",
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
        "id": -700518,
        "label": "实时值",
        "remark": "实时值。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 11,
        "required": false,
        "db_column": "metric_value",
        "dict_code": null,
        "field_code": "metricValue",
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
        "id": -700519,
        "label": "处理描述",
        "remark": "处理描述。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 12,
        "required": false,
        "db_column": "process_description",
        "dict_code": null,
        "field_code": "processDescription",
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
        "id": -700520,
        "label": "处理状态",
        "remark": "处理状态。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 13,
        "required": false,
        "db_column": "process_status",
        "dict_code": "iot_fault_alarm_process_status",
        "field_code": "processStatus",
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
        "id": -700521,
        "label": "处理时间",
        "remark": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 14,
        "required": false,
        "db_column": "process_time",
        "dict_code": null,
        "field_code": "processTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700523,
        "label": "恢复时间",
        "remark": "恢复时间。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 16,
        "required": false,
        "db_column": "recover_time",
        "dict_code": null,
        "field_code": "recoverTime",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-08T11:00:00",
        "kotlin_type": "java.time.LocalDateTime",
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
        "id": -700524,
        "label": "备注",
        "remark": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 17,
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
        "id": -700525,
        "label": "触发规则编码",
        "remark": "触发规则编码。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 18,
        "required": false,
        "db_column": "rule_code",
        "dict_code": null,
        "field_code": "ruleCode",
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
        "id": -700526,
        "label": "触发规则名称",
        "remark": "触发规则名称。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 19,
        "required": false,
        "db_column": "rule_name",
        "dict_code": null,
        "field_code": "ruleName",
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
        "id": -700528,
        "label": "阈值",
        "remark": "阈值。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 21,
        "required": false,
        "db_column": "threshold_value",
        "dict_code": null,
        "field_code": "thresholdValue",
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
        "id": -700529,
        "label": "触发来源",
        "remark": "触发来源。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 22,
        "required": false,
        "db_column": "trigger_source",
        "dict_code": "iot_fault_alarm_trigger_source",
        "field_code": "triggerSource",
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
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_query
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_query, $code_studio_baseline$
[
    {
        "id": -2026081902020,
        "label": "关键词",
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 1,
        "query_code": "keyword",
        "create_time": "2026-08-19T02:00:00",
        "query_logic": "OR",
        "update_time": "2026-08-19T02:00:00"
    },
    {
        "id": -2026081902021,
        "label": "工单状态",
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 2,
        "query_code": "status",
        "create_time": "2026-08-19T02:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-19T02:00:00"
    },
    {
        "id": -2026081902022,
        "label": "设备编号",
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 3,
        "query_code": "deviceId",
        "create_time": "2026-08-19T02:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-19T02:00:00"
    },
    {
        "id": -2026081821021,
        "label": "工单类型",
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 4,
        "query_code": "workOrderType",
        "create_time": "2026-08-18T21:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-19T02:00:00"
    },
    {
        "id": -2026081821022,
        "label": "租户编号",
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 5,
        "query_code": "tenantId",
        "create_time": "2026-08-18T21:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-19T02:00:00"
    },
    {
        "id": -2026081821023,
        "label": "创建时间",
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 6,
        "query_code": "createTime",
        "create_time": "2026-08-18T21:00:00",
        "query_logic": "AND",
        "update_time": "2026-08-19T02:00:00"
    },
    {
        "id": -2026081820481,
        "label": "按配置名称查询。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 10,
        "query_code": "name",
        "create_time": "2026-08-18T20:40:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T20:40:00"
    },
    {
        "id": -2026081820482,
        "label": "按配置状态查询。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 11,
        "query_code": "status",
        "create_time": "2026-08-18T20:40:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T20:40:00"
    },
    {
        "id": -2026081820483,
        "label": "按创建时间查询。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 12,
        "query_code": "createTime",
        "create_time": "2026-08-18T20:40:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T20:40:00"
    },
    {
        "id": -2026081820484,
        "label": "按规则名称查询。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 10,
        "query_code": "name",
        "create_time": "2026-08-18T20:40:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T20:40:00"
    },
    {
        "id": -2026081820485,
        "label": "按规则状态查询。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 11,
        "query_code": "status",
        "create_time": "2026-08-18T20:40:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T20:40:00"
    },
    {
        "id": -2026081820486,
        "label": "按创建时间查询。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820401,
        "order_no": 12,
        "query_code": "createTime",
        "create_time": "2026-08-18T20:40:00",
        "query_logic": "AND",
        "update_time": "2026-08-18T20:40:00"
    },
    {
        "id": -800228,
        "label": "告警规则名称。",
        "creator": null,
        "updater": null,
        "model_id": -5021,
        "order_no": 1,
        "query_code": "alertRuleName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800229,
        "label": "设备编号。",
        "creator": null,
        "updater": null,
        "model_id": -5021,
        "order_no": 2,
        "query_code": "deviceTypeDOId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800230,
        "label": "告警标签。",
        "creator": null,
        "updater": null,
        "model_id": -5021,
        "order_no": 3,
        "query_code": "warningLabel",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800231,
        "label": "访问模式。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 1,
        "query_code": "accessMode",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800232,
        "label": "数据类型。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 2,
        "query_code": "dataType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800233,
        "label": "功能描述。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 3,
        "query_code": "description",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800234,
        "label": "功能标识。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 4,
        "query_code": "identifier",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800235,
        "label": "功能名称。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 5,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800237,
        "label": "功能类型。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 7,
        "query_code": "type",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800238,
        "label": "数据单位。",
        "creator": null,
        "updater": null,
        "model_id": -5020,
        "order_no": 8,
        "query_code": "unit",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800239,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 1,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800240,
        "label": "规则名称。",
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 2,
        "query_code": "ruleName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800241,
        "label": "状态，0 为关闭，1 为开启。",
        "creator": null,
        "updater": null,
        "model_id": -5019,
        "order_no": 3,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800242,
        "label": "故障上报编号。",
        "creator": null,
        "updater": null,
        "model_id": -5018,
        "order_no": 1,
        "query_code": "malfunctionId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800243,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5018,
        "order_no": 2,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800244,
        "label": "任务状态编码。",
        "creator": null,
        "updater": null,
        "model_id": -5018,
        "order_no": 3,
        "query_code": "taskStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800245,
        "label": "乐观锁版本号。",
        "creator": null,
        "updater": null,
        "model_id": -5018,
        "order_no": 4,
        "query_code": "version",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": 2090714635891253248,
        "label": "故障描述。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 1,
        "query_code": "faultDescription",
        "create_time": "2026-08-21T16:16:27.454072",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.454086"
    },
    {
        "id": 2090714636071608320,
        "label": "故障位置。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 2,
        "query_code": "faultLocation",
        "create_time": "2026-08-21T16:16:27.496301",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.496315"
    },
    {
        "id": 2090714636172271616,
        "label": "故障类型。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 3,
        "query_code": "faultType",
        "create_time": "2026-08-21T16:16:27.520421",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.520437"
    },
    {
        "id": 2090714636272934912,
        "label": "上报图片文件编号 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 4,
        "query_code": "imageFileIds",
        "create_time": "2026-08-21T16:16:27.544289",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.544302"
    },
    {
        "id": 2090714636411346944,
        "label": "维修工单号。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 5,
        "query_code": "orderNo",
        "create_time": "2026-08-21T16:16:27.577904",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.577922"
    },
    {
        "id": 2090714636512010240,
        "label": "上报时间。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 6,
        "query_code": "reportingTime",
        "create_time": "2026-08-21T16:16:27.601649",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.601661"
    },
    {
        "id": 2090714636625256448,
        "label": "由关联维修任务计算出的故障处理状态。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 7,
        "query_code": "taskStatus",
        "create_time": "2026-08-21T16:16:27.62831",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.628318"
    },
    {
        "id": 2090714636730114048,
        "label": "紧急状态。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 8,
        "query_code": "urgentStatus",
        "create_time": "2026-08-21T16:16:27.653508",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.653519"
    },
    {
        "id": 2090714636881108992,
        "label": "上报视频文件编号 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 9,
        "query_code": "videoFileIds",
        "create_time": "2026-08-21T16:16:27.689273",
        "query_logic": "AND",
        "update_time": "2026-08-21T16:16:27.689286"
    },
    {
        "id": -800255,
        "label": "协议描述或 JSON 配置。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
        "order_no": 1,
        "query_code": "config",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800256,
        "label": "协议名称。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
        "order_no": 2,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800257,
        "label": "协议解析码，驱动插件通过此码匹配协议。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
        "order_no": 3,
        "query_code": "protocolKey",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800258,
        "label": "接入协议类型。",
        "creator": null,
        "updater": null,
        "model_id": -5016,
        "order_no": 4,
        "query_code": "protocolType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800271,
        "label": "设备认证方式。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 1,
        "query_code": "authType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800272,
        "label": "产品分类编号。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 2,
        "query_code": "categoryId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800273,
        "label": "产品配置。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 3,
        "query_code": "config",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800274,
        "label": "数据格式。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 4,
        "query_code": "dataFormat",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800275,
        "label": "产品描述。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 5,
        "query_code": "description",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800276,
        "label": "设备数量。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 6,
        "query_code": "deviceCount",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800277,
        "label": "驱动绑定状态。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 7,
        "query_code": "driverBindStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800278,
        "label": "产品图标。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 8,
        "query_code": "icon",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800279,
        "label": "产品图片。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 9,
        "query_code": "image",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800280,
        "label": "生产厂家。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 10,
        "query_code": "manufacturer",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800281,
        "label": "产品型号。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 11,
        "query_code": "model",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800282,
        "label": "产品名称。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 12,
        "query_code": "name",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800283,
        "label": "设备联网方式。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 13,
        "query_code": "netType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800284,
        "label": "产品标识。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 14,
        "query_code": "productKey",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800285,
        "label": "接入协议编号。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 15,
        "query_code": "protocolId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800286,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 16,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800287,
        "label": "产品状态。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 17,
        "query_code": "state",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800288,
        "label": "使用场景。",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 18,
        "query_code": "useScenarios",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800289,
        "label": "算法模型。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 1,
        "query_code": "algorithmModel",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800290,
        "label": "算法版本。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 2,
        "query_code": "algorithmVersion",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800291,
        "label": "置信度。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 3,
        "query_code": "confidence",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800292,
        "label": "关联 IoT 设备编号。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 4,
        "query_code": "deviceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800293,
        "label": "预计故障时间。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 5,
        "query_code": "expectedFaultTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800294,
        "label": "特征摘要。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 6,
        "query_code": "featureSummary",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800295,
        "label": "预测故障类型。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 7,
        "query_code": "predictedFaultType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800296,
        "label": "预警编号。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 8,
        "query_code": "predictionCode",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800297,
        "label": "预警内容。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 9,
        "query_code": "predictionContent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800298,
        "label": "预警等级字典编码。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 10,
        "query_code": "predictionLevel",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800299,
        "label": "预警状态：ACTIVE 生效中，CLOSED 已关闭，IGNORED 已忽略。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 11,
        "query_code": "predictionStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800300,
        "label": "预测时间。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 12,
        "query_code": "predictionTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800301,
        "label": "预警类型。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 13,
        "query_code": "predictionType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800302,
        "label": "预测窗口。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 14,
        "query_code": "predictionWindow",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800303,
        "label": "处理描述。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 15,
        "query_code": "processDescription",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800304,
        "label": "处理状态字典编码。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 16,
        "query_code": "processStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800305,
        "label": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 17,
        "query_code": "processTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800306,
        "label": "处理人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 18,
        "query_code": "processorId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800307,
        "label": "算法原始预测结果 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 19,
        "query_code": "rawResultJson",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800308,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 20,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800309,
        "label": "风险分。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 21,
        "query_code": "riskScore",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800310,
        "label": "处理建议。",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 22,
        "query_code": "suggestion",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800311,
        "label": "保养完成时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 1,
        "query_code": "completeTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800312,
        "label": "完成人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 2,
        "query_code": "completedById",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800313,
        "label": "本次保养耗时，单位为秒。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 3,
        "query_code": "durationSeconds",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800314,
        "label": "负责人联系方式。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 4,
        "query_code": "handlerMobile",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800315,
        "label": "负责人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 5,
        "query_code": "handlerName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800316,
        "label": "保养计划编号。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 6,
        "query_code": "maintenancePlanId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800317,
        "label": "保养结果。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 7,
        "query_code": "maintenanceResult",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800318,
        "label": "注意事项。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 8,
        "query_code": "notice",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800319,
        "label": "工单编号。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 9,
        "query_code": "orderNo",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800320,
        "label": "任务逾期时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 10,
        "query_code": "overdueTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800321,
        "label": "计划保养时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 11,
        "query_code": "plannedTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800322,
        "label": "保养标准。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 12,
        "query_code": "standard",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800323,
        "label": "实际开始保养时间。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 13,
        "query_code": "startTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800324,
        "label": "开始人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 14,
        "query_code": "startedById",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800325,
        "label": "保养任务状态。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 15,
        "query_code": "taskStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800326,
        "label": "所需工具与配件。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 16,
        "query_code": "tools",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800327,
        "label": "乐观锁版本号。",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 17,
        "query_code": "version",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800328,
        "label": "设备编号。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 1,
        "query_code": "deviceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800329,
        "label": "负责人联系方式。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 2,
        "query_code": "handlerMobile",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800330,
        "label": "负责人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 3,
        "query_code": "handlerName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800331,
        "label": "最后生成任务时间。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 4,
        "query_code": "lastGenerateTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800332,
        "label": "保养类型。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 5,
        "query_code": "maintenanceType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800333,
        "label": "下次生成保养任务时间。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 6,
        "query_code": "nextGenerateTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800334,
        "label": "注意事项。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 7,
        "query_code": "notice",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800335,
        "label": "保养周期，单位为天。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 8,
        "query_code": "periodDays",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800336,
        "label": "保养标准。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 9,
        "query_code": "standard",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800337,
        "label": "启用状态，0 关闭、1 开启。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 10,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800338,
        "label": "所需工具与配件。",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 11,
        "query_code": "tools",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800339,
        "label": "截止时间。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 1,
        "query_code": "deadlineTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800340,
        "label": "任务描述。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 2,
        "query_code": "description",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800341,
        "label": "设备编号。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 3,
        "query_code": "deviceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800342,
        "label": "处理内容。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 4,
        "query_code": "handleContent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800343,
        "label": "处理文件编号 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 5,
        "query_code": "handleFileIds",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800344,
        "label": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 6,
        "query_code": "handleTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800345,
        "label": "处理人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 7,
        "query_code": "handlerId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800346,
        "label": "处理人电话。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 8,
        "query_code": "handlerMobile",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800347,
        "label": "处理人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 9,
        "query_code": "handlerName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800348,
        "label": "纬度。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 10,
        "query_code": "latitude",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800349,
        "label": "当前位置名称。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 11,
        "query_code": "locationName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800350,
        "label": "经度。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 12,
        "query_code": "longitude",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800351,
        "label": "巡检计划编号。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 13,
        "query_code": "patrolPlanId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800352,
        "label": "巡检路线编号。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 14,
        "query_code": "patrolRouteId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800353,
        "label": "计划时间。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 15,
        "query_code": "planTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800354,
        "label": "项目编号。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 16,
        "query_code": "projectId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800355,
        "label": "巡检任务状态。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 17,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800356,
        "label": "巡检任务编号。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 18,
        "query_code": "taskNo",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800357,
        "label": "巡检任务标题。",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 19,
        "query_code": "title",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800358,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 1,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800359,
        "label": "路线名称。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 2,
        "query_code": "routeName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800360,
        "label": "路线编号。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 3,
        "query_code": "routeNo",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800361,
        "label": "启用状态。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 4,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800362,
        "label": "巡检位置。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 1,
        "query_code": "locationName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800363,
        "label": "巡检点名称。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 2,
        "query_code": "pointName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800364,
        "label": "巡检点编号。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 3,
        "query_code": "pointNo",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800365,
        "label": "巡检点类型。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 4,
        "query_code": "pointType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800366,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 5,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800367,
        "label": "启用状态。",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 6,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800368,
        "label": "巡检周期类型，day 日、week 周、month 月。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 1,
        "query_code": "cycleType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800369,
        "label": "周期配置。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 2,
        "query_code": "cycleValue",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800370,
        "label": "截止时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 3,
        "query_code": "deadlineTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800371,
        "label": "设备编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 4,
        "query_code": "deviceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800372,
        "label": "巡检结束日期。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 5,
        "query_code": "endDate",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800373,
        "label": "巡检结束时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 6,
        "query_code": "endTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800374,
        "label": "处理人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 7,
        "query_code": "handlerId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800375,
        "label": "处理人联系方式。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 8,
        "query_code": "handlerMobile",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800376,
        "label": "处理人姓名。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 9,
        "query_code": "handlerName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800377,
        "label": "最后生成任务时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 10,
        "query_code": "lastGenerateTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800378,
        "label": "计划名称。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 11,
        "query_code": "planName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800379,
        "label": "计划编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 12,
        "query_code": "planNo",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800380,
        "label": "计划执行时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 13,
        "query_code": "planTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800381,
        "label": "项目编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 14,
        "query_code": "projectId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800382,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 15,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800383,
        "label": "巡检路线编号。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 16,
        "query_code": "routeId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800384,
        "label": "巡检开始日期。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 17,
        "query_code": "startDate",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800385,
        "label": "巡检开始时间。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 18,
        "query_code": "startTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800386,
        "label": "启用状态。",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 19,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800387,
        "label": "事件描述。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 1,
        "query_code": "description",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800388,
        "label": "关联设备编号。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 2,
        "query_code": "deviceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800389,
        "label": "事件内容。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 3,
        "query_code": "eventContent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800390,
        "label": "事件时间。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 4,
        "query_code": "eventTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800391,
        "label": "事件类型。",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 5,
        "query_code": "eventType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800406,
        "label": "设备激活时间。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 1,
        "query_code": "activeTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800407,
        "label": "设备详细地址。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 2,
        "query_code": "address",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800408,
        "label": "设备分类面包屑。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 3,
        "query_code": "categoryBreadcrumbs",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800409,
        "label": "设备唯一标识。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 4,
        "query_code": "deviceKey",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800410,
        "label": "设备名称。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 5,
        "query_code": "deviceName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800411,
        "label": "设备连接状态。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 6,
        "query_code": "deviceStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800412,
        "label": "设备三色灯状态。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 7,
        "query_code": "deviceThreeColor",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800413,
        "label": "设备运行状态。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 8,
        "query_code": "deviceWorkStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800414,
        "label": "图片地址。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 9,
        "query_code": "image",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800415,
        "label": "所属行业。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 10,
        "query_code": "industryType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800416,
        "label": "安装日期。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 11,
        "query_code": "installDate",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800417,
        "label": "心跳保活时间，单位为秒。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 12,
        "query_code": "keepaliveTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800418,
        "label": "纬度。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 13,
        "query_code": "latitude",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800419,
        "label": "经度。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 14,
        "query_code": "longitude",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800420,
        "label": "最后离线时间。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 15,
        "query_code": "offlineTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800421,
        "label": "最后上线时间。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 16,
        "query_code": "onlineTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800422,
        "label": "所属产品编号。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 17,
        "query_code": "productId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800423,
        "label": "额定电流。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 18,
        "query_code": "ratedCurrent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800424,
        "label": "天津规则方案作用域编号。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 19,
        "query_code": "rulePlanId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800425,
        "label": "设备序列号。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 20,
        "query_code": "serialNumber",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800426,
        "label": "设备启用状态。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 21,
        "query_code": "status",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800427,
        "label": "供电拓扑节点限值电流。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 22,
        "query_code": "topologyLimitCurrent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800428,
        "label": "视频地址。",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 23,
        "query_code": "videoUrl",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800429,
        "label": "错误信息。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 1,
        "query_code": "errorMessage",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800430,
        "label": "协议类型。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 2,
        "query_code": "protocolType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800431,
        "label": "命令参数 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 3,
        "query_code": "requestParams",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800432,
        "label": "返回结果 JSON。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 4,
        "query_code": "responseResult",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800433,
        "label": "是否下发成功。",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 5,
        "query_code": "success",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800434,
        "label": "告警内容。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 1,
        "query_code": "alarmContent",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800435,
        "label": "告警等级。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 2,
        "query_code": "alarmLevel",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800436,
        "label": "告警状态。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 3,
        "query_code": "alarmStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800437,
        "label": "告警时间。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 4,
        "query_code": "alarmTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800438,
        "label": "告警类型。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 5,
        "query_code": "alarmType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800439,
        "label": "IoT 设备编号。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 6,
        "query_code": "deviceId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800440,
        "label": "故障类型。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 7,
        "query_code": "faultType",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800441,
        "label": "指标编码。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 8,
        "query_code": "metricCode",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800442,
        "label": "指标名称。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 9,
        "query_code": "metricName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800443,
        "label": "实时值。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 10,
        "query_code": "metricValue",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800444,
        "label": "处理描述。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 11,
        "query_code": "processDescription",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800445,
        "label": "处理状态。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 12,
        "query_code": "processStatus",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800446,
        "label": "处理时间。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 13,
        "query_code": "processTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800447,
        "label": "处理人编号。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 14,
        "query_code": "processorId",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800448,
        "label": "恢复时间。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 15,
        "query_code": "recoverTime",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800449,
        "label": "备注。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 16,
        "query_code": "remark",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800450,
        "label": "触发规则编码。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 17,
        "query_code": "ruleCode",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800451,
        "label": "触发规则名称。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 18,
        "query_code": "ruleName",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800452,
        "label": "阈值。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 19,
        "query_code": "thresholdValue",
        "create_time": "2026-08-08T11:00:00",
        "query_logic": "AND",
        "update_time": null
    },
    {
        "id": -800453,
        "label": "触发来源。",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 20,
        "query_code": "triggerSource",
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
        "id": -2026081902033,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081902022,
        "field_code": "deviceId",
        "param_name": "deviceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "query_operator": "EQ"
    },
    {
        "id": -2026081902032,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081902021,
        "field_code": "workOrderStatus",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "query_operator": "EQ"
    },
    {
        "id": -2026081902030,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081902020,
        "field_code": "orderNo",
        "param_name": "keyword",
        "value_type": "SINGLE",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:10",
        "query_operator": "LIKE"
    },
    {
        "id": -2026081902031,
        "creator": null,
        "updater": null,
        "order_no": 2,
        "query_id": -2026081902020,
        "field_code": "title",
        "param_name": "keyword",
        "value_type": "SINGLE",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:10",
        "query_operator": "LIKE"
    },
    {
        "id": -2026081821043,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081821023,
        "field_code": "createTime",
        "param_name": "createTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-18T21:00:00",
        "update_time": "2026-08-18T21:00:00",
        "query_operator": "TIME_RANGE"
    },
    {
        "id": -2026081821042,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081821022,
        "field_code": "tenantId",
        "param_name": "tenantId",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T21:00:00",
        "update_time": "2026-08-18T21:00:00",
        "query_operator": "EQ"
    },
    {
        "id": -2026081821041,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081821021,
        "field_code": "workOrderType",
        "param_name": "workOrderType",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T21:00:00",
        "update_time": "2026-08-18T21:00:00",
        "query_operator": "EQ"
    },
    {
        "id": -2026081820501,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081820486,
        "field_code": "createTime",
        "param_name": "createTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "query_operator": "TIME_RANGE"
    },
    {
        "id": -2026081820502,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081820485,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "query_operator": "EQ"
    },
    {
        "id": -2026081820503,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081820484,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "query_operator": "LIKE"
    },
    {
        "id": -2026081820504,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081820483,
        "field_code": "createTime",
        "param_name": "createTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "query_operator": "TIME_RANGE"
    },
    {
        "id": -2026081820505,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081820482,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "query_operator": "EQ"
    },
    {
        "id": -2026081820506,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -2026081820481,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-18T20:40:00",
        "update_time": "2026-08-18T20:40:00",
        "query_operator": "LIKE"
    },
    {
        "id": -900432,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800453,
        "field_code": "triggerSource",
        "param_name": "triggerSource",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900433,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800452,
        "field_code": "thresholdValue",
        "param_name": "thresholdValue",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900434,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800451,
        "field_code": "ruleName",
        "param_name": "ruleName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900435,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800450,
        "field_code": "ruleCode",
        "param_name": "ruleCode",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900436,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800449,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900437,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800448,
        "field_code": "recoverTime",
        "param_name": "recoverTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900438,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800447,
        "field_code": "processorId",
        "param_name": "processorId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900439,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800446,
        "field_code": "processTime",
        "param_name": "processTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900440,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800445,
        "field_code": "processStatus",
        "param_name": "processStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900441,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800444,
        "field_code": "processDescription",
        "param_name": "processDescription",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900442,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800443,
        "field_code": "metricValue",
        "param_name": "metricValue",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900443,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800442,
        "field_code": "metricName",
        "param_name": "metricName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900444,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800441,
        "field_code": "metricCode",
        "param_name": "metricCode",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900445,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800440,
        "field_code": "faultType",
        "param_name": "faultType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900446,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800439,
        "field_code": "deviceId",
        "param_name": "deviceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900447,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800438,
        "field_code": "alarmType",
        "param_name": "alarmType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900448,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800437,
        "field_code": "alarmTime",
        "param_name": "alarmTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900449,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800436,
        "field_code": "alarmStatus",
        "param_name": "alarmStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900450,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800435,
        "field_code": "alarmLevel",
        "param_name": "alarmLevel",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900451,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800434,
        "field_code": "alarmContent",
        "param_name": "alarmContent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900427,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800433,
        "field_code": "success",
        "param_name": "success",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900428,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800432,
        "field_code": "responseResult",
        "param_name": "responseResult",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900429,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800431,
        "field_code": "requestParams",
        "param_name": "requestParams",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900430,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800430,
        "field_code": "protocolType",
        "param_name": "protocolType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900431,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800429,
        "field_code": "errorMessage",
        "param_name": "errorMessage",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900404,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800428,
        "field_code": "videoUrl",
        "param_name": "videoUrl",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900405,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800427,
        "field_code": "topologyLimitCurrent",
        "param_name": "topologyLimitCurrent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900406,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800426,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900407,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800425,
        "field_code": "serialNumber",
        "param_name": "serialNumber",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900408,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800424,
        "field_code": "rulePlanId",
        "param_name": "rulePlanId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900409,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800423,
        "field_code": "ratedCurrent",
        "param_name": "ratedCurrent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900410,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800422,
        "field_code": "productId",
        "param_name": "productId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900411,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800421,
        "field_code": "onlineTime",
        "param_name": "onlineTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900412,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800420,
        "field_code": "offlineTime",
        "param_name": "offlineTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900413,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800419,
        "field_code": "longitude",
        "param_name": "longitude",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900414,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800418,
        "field_code": "latitude",
        "param_name": "latitude",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900415,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800417,
        "field_code": "keepaliveTime",
        "param_name": "keepaliveTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900416,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800416,
        "field_code": "installDate",
        "param_name": "installDate",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900417,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800415,
        "field_code": "industryType",
        "param_name": "industryType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900418,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800414,
        "field_code": "image",
        "param_name": "image",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900419,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800413,
        "field_code": "deviceWorkStatus",
        "param_name": "deviceWorkStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900420,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800412,
        "field_code": "deviceThreeColor",
        "param_name": "deviceThreeColor",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900421,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800411,
        "field_code": "deviceStatus",
        "param_name": "deviceStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900422,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800410,
        "field_code": "name",
        "param_name": "deviceName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900423,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800409,
        "field_code": "deviceKey",
        "param_name": "deviceKey",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900424,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800408,
        "field_code": "categoryBreadcrumbs",
        "param_name": "categoryBreadcrumbs",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900425,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800407,
        "field_code": "address",
        "param_name": "address",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900426,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800406,
        "field_code": "activeTime",
        "param_name": "activeTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900385,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800391,
        "field_code": "eventType",
        "param_name": "eventType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900386,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800390,
        "field_code": "eventTime",
        "param_name": "eventTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900387,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800389,
        "field_code": "eventContent",
        "param_name": "eventContent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900388,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800388,
        "field_code": "deviceId",
        "param_name": "deviceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900389,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800387,
        "field_code": "description",
        "param_name": "description",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900366,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800386,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900367,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800385,
        "field_code": "startTime",
        "param_name": "startTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900368,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800384,
        "field_code": "startDate",
        "param_name": "startDate",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900369,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800383,
        "field_code": "routeId",
        "param_name": "routeId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900370,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800382,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900371,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800381,
        "field_code": "projectId",
        "param_name": "projectId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900372,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800380,
        "field_code": "planTime",
        "param_name": "planTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900373,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800379,
        "field_code": "planNo",
        "param_name": "planNo",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900374,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800378,
        "field_code": "planName",
        "param_name": "planName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900375,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800377,
        "field_code": "lastGenerateTime",
        "param_name": "lastGenerateTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900376,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800376,
        "field_code": "handlerName",
        "param_name": "handlerName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900377,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800375,
        "field_code": "handlerMobile",
        "param_name": "handlerMobile",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900378,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800374,
        "field_code": "handlerId",
        "param_name": "handlerId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900379,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800373,
        "field_code": "endTime",
        "param_name": "endTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900380,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800372,
        "field_code": "endDate",
        "param_name": "endDate",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900381,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800371,
        "field_code": "deviceId",
        "param_name": "deviceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900382,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800370,
        "field_code": "deadlineTime",
        "param_name": "deadlineTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900383,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800369,
        "field_code": "cycleValue",
        "param_name": "cycleValue",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900384,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800368,
        "field_code": "cycleType",
        "param_name": "cycleType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900360,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800367,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900361,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800366,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900362,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800365,
        "field_code": "pointType",
        "param_name": "pointType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900363,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800364,
        "field_code": "pointNo",
        "param_name": "pointNo",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900364,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800363,
        "field_code": "pointName",
        "param_name": "pointName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900365,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800362,
        "field_code": "locationName",
        "param_name": "locationName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900356,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800361,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900357,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800360,
        "field_code": "routeNo",
        "param_name": "routeNo",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900358,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800359,
        "field_code": "routeName",
        "param_name": "routeName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900359,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800358,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900337,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800357,
        "field_code": "title",
        "param_name": "title",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900338,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800356,
        "field_code": "orderNo",
        "param_name": "taskNo",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": "2026-08-19T02:00:00",
        "query_operator": "LIKE"
    },
    {
        "id": -900339,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800355,
        "field_code": "workOrderStatus",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": "2026-08-19T02:00:00",
        "query_operator": "EQ"
    },
    {
        "id": -900340,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800354,
        "field_code": "projectId",
        "param_name": "projectId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900341,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800353,
        "field_code": "planTime",
        "param_name": "planTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900342,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800352,
        "field_code": "patrolRouteId",
        "param_name": "patrolRouteId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900343,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800351,
        "field_code": "patrolPlanId",
        "param_name": "patrolPlanId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900344,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800350,
        "field_code": "longitude",
        "param_name": "longitude",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900345,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800349,
        "field_code": "locationName",
        "param_name": "locationName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900346,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800348,
        "field_code": "latitude",
        "param_name": "latitude",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900347,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800347,
        "field_code": "handlerName",
        "param_name": "handlerName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900348,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800346,
        "field_code": "handlerMobile",
        "param_name": "handlerMobile",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900349,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800345,
        "field_code": "handlerId",
        "param_name": "handlerId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900350,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800344,
        "field_code": "handleTime",
        "param_name": "handleTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900351,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800343,
        "field_code": "handleFileIds",
        "param_name": "handleFileIds",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900352,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800342,
        "field_code": "handleContent",
        "param_name": "handleContent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900353,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800341,
        "field_code": "deviceId",
        "param_name": "deviceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900354,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800340,
        "field_code": "description",
        "param_name": "description",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900355,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800339,
        "field_code": "deadlineTime",
        "param_name": "deadlineTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900326,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800338,
        "field_code": "tools",
        "param_name": "tools",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900327,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800337,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900328,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800336,
        "field_code": "standard",
        "param_name": "standard",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900329,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800335,
        "field_code": "periodDays",
        "param_name": "periodDays",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900330,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800334,
        "field_code": "notice",
        "param_name": "notice",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900331,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800333,
        "field_code": "nextGenerateTime",
        "param_name": "nextGenerateTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900332,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800332,
        "field_code": "maintenanceType",
        "param_name": "maintenanceType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900333,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800331,
        "field_code": "lastGenerateTime",
        "param_name": "lastGenerateTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900334,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800330,
        "field_code": "handlerName",
        "param_name": "handlerName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900335,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800329,
        "field_code": "handlerMobile",
        "param_name": "handlerMobile",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900336,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800328,
        "field_code": "deviceId",
        "param_name": "deviceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900309,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800327,
        "field_code": "version",
        "param_name": "version",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900310,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800326,
        "field_code": "tools",
        "param_name": "tools",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900311,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800325,
        "field_code": "workOrderStatus",
        "param_name": "taskStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": "2026-08-19T02:00:00",
        "query_operator": "EQ"
    },
    {
        "id": -900312,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800324,
        "field_code": "startedById",
        "param_name": "startedById",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900313,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800323,
        "field_code": "startTime",
        "param_name": "startTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900314,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800322,
        "field_code": "standard",
        "param_name": "standard",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900315,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800321,
        "field_code": "plannedTime",
        "param_name": "plannedTime",
        "value_type": "DATETIME_RANGE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "BETWEEN"
    },
    {
        "id": -900316,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800320,
        "field_code": "overdueTime",
        "param_name": "overdueTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900317,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800319,
        "field_code": "orderNo",
        "param_name": "orderNo",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900318,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800318,
        "field_code": "notice",
        "param_name": "notice",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900319,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800317,
        "field_code": "maintenanceResult",
        "param_name": "maintenanceResult",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900320,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800316,
        "field_code": "maintenancePlanId",
        "param_name": "maintenancePlanId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900321,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800315,
        "field_code": "handlerName",
        "param_name": "handlerName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900322,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800314,
        "field_code": "handlerMobile",
        "param_name": "handlerMobile",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900323,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800313,
        "field_code": "durationSeconds",
        "param_name": "durationSeconds",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900324,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800312,
        "field_code": "completedById",
        "param_name": "completedById",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900325,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800311,
        "field_code": "completeTime",
        "param_name": "completeTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900287,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800310,
        "field_code": "suggestion",
        "param_name": "suggestion",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900288,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800309,
        "field_code": "riskScore",
        "param_name": "riskScore",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900289,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800308,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900290,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800307,
        "field_code": "rawResultJson",
        "param_name": "rawResultJson",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900291,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800306,
        "field_code": "processorId",
        "param_name": "processorId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900292,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800305,
        "field_code": "processTime",
        "param_name": "processTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900293,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800304,
        "field_code": "processStatus",
        "param_name": "processStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900294,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800303,
        "field_code": "processDescription",
        "param_name": "processDescription",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900295,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800302,
        "field_code": "predictionWindow",
        "param_name": "predictionWindow",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900296,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800301,
        "field_code": "predictionType",
        "param_name": "predictionType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900297,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800300,
        "field_code": "predictionTime",
        "param_name": "predictionTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900298,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800299,
        "field_code": "predictionStatus",
        "param_name": "predictionStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900299,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800298,
        "field_code": "predictionLevel",
        "param_name": "predictionLevel",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900300,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800297,
        "field_code": "predictionContent",
        "param_name": "predictionContent",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900301,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800296,
        "field_code": "predictionCode",
        "param_name": "predictionCode",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900302,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800295,
        "field_code": "predictedFaultType",
        "param_name": "predictedFaultType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900303,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800294,
        "field_code": "featureSummary",
        "param_name": "featureSummary",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900304,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800293,
        "field_code": "expectedFaultTime",
        "param_name": "expectedFaultTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900305,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800292,
        "field_code": "deviceId",
        "param_name": "deviceId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900306,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800291,
        "field_code": "confidence",
        "param_name": "confidence",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900307,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800290,
        "field_code": "algorithmVersion",
        "param_name": "algorithmVersion",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900308,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800289,
        "field_code": "algorithmModel",
        "param_name": "algorithmModel",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900269,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800288,
        "field_code": "useScenarios",
        "param_name": "useScenarios",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900270,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800287,
        "field_code": "state",
        "param_name": "state",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900271,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800286,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900272,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800285,
        "field_code": "protocolId",
        "param_name": "protocolId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900273,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800284,
        "field_code": "productKey",
        "param_name": "productKey",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900274,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800283,
        "field_code": "netType",
        "param_name": "netType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900275,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800282,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900276,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800281,
        "field_code": "model",
        "param_name": "model",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900277,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800280,
        "field_code": "manufacturer",
        "param_name": "manufacturer",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900278,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800279,
        "field_code": "image",
        "param_name": "image",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900279,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800278,
        "field_code": "icon",
        "param_name": "icon",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900280,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800277,
        "field_code": "driverBindStatus",
        "param_name": "driverBindStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900281,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800276,
        "field_code": "deviceCount",
        "param_name": "deviceCount",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900282,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800275,
        "field_code": "description",
        "param_name": "description",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900283,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800274,
        "field_code": "dataFormat",
        "param_name": "dataFormat",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900284,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800273,
        "field_code": "config",
        "param_name": "config",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900285,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800272,
        "field_code": "categoryId",
        "param_name": "categoryId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900286,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800271,
        "field_code": "authType",
        "param_name": "authType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900253,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800258,
        "field_code": "protocolType",
        "param_name": "protocolType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900254,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800257,
        "field_code": "protocolKey",
        "param_name": "protocolKey",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900255,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800256,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900256,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800255,
        "field_code": "config",
        "param_name": "config",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900240,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800245,
        "field_code": "version",
        "param_name": "version",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900241,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800244,
        "field_code": "workOrderStatus",
        "param_name": "taskStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": "2026-08-19T02:00:00",
        "query_operator": "EQ"
    },
    {
        "id": -900242,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800243,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900243,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800242,
        "field_code": "malfunctionId",
        "param_name": "malfunctionId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900237,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800241,
        "field_code": "status",
        "param_name": "status",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900238,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800240,
        "field_code": "ruleName",
        "param_name": "ruleName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900239,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800239,
        "field_code": "remark",
        "param_name": "remark",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900229,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800238,
        "field_code": "unit",
        "param_name": "unit",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900230,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800237,
        "field_code": "type",
        "param_name": "type",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900232,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800235,
        "field_code": "name",
        "param_name": "name",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900233,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800234,
        "field_code": "identifier",
        "param_name": "identifier",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900234,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800233,
        "field_code": "description",
        "param_name": "description",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "LIKE"
    },
    {
        "id": -900235,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800232,
        "field_code": "dataType",
        "param_name": "dataType",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900236,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800231,
        "field_code": "accessMode",
        "param_name": "accessMode",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900226,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800230,
        "field_code": "warningLabel",
        "param_name": "warningLabel",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900227,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800229,
        "field_code": "deviceTypeDOId",
        "param_name": "deviceTypeDOId",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": -900228,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": -800228,
        "field_code": "alertRuleName",
        "param_name": "alertRuleName",
        "value_type": "SINGLE",
        "create_time": "2026-08-08T11:00:00",
        "update_time": null,
        "query_operator": "EQ"
    },
    {
        "id": 2090714636000305152,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714635891253248,
        "field_code": "faultDescription",
        "param_name": "faultDescription",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.479841",
        "update_time": "2026-08-21T16:16:27.47986",
        "query_operator": "LIKE"
    },
    {
        "id": 2090714636121939968,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636071608320,
        "field_code": "faultLocation",
        "param_name": "faultLocation",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.508952",
        "update_time": "2026-08-21T16:16:27.508965",
        "query_operator": "EQ"
    },
    {
        "id": 2090714636226797568,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636172271616,
        "field_code": "faultType",
        "param_name": "faultType",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.533133",
        "update_time": "2026-08-21T16:16:27.533145",
        "query_operator": "EQ"
    },
    {
        "id": 2090714636361015296,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636272934912,
        "field_code": "imageFileIds",
        "param_name": "imageFileIds",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.565369",
        "update_time": "2026-08-21T16:16:27.56538",
        "query_operator": "EQ"
    },
    {
        "id": 2090714636461678592,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636411346944,
        "field_code": "orderNo",
        "param_name": "orderNo",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.589547",
        "update_time": "2026-08-21T16:16:27.589563",
        "query_operator": "LIKE"
    },
    {
        "id": 2090714636579119104,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636512010240,
        "field_code": "reportingTime",
        "param_name": "reportingTime",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.617086",
        "update_time": "2026-08-21T16:16:27.617099",
        "query_operator": "EQ"
    },
    {
        "id": 2090714636671393792,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636625256448,
        "field_code": "workOrderStatus",
        "param_name": "taskStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.639777",
        "update_time": "2026-08-21T16:16:27.639789",
        "query_operator": "EQ"
    },
    {
        "id": 2090714636776251392,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636730114048,
        "field_code": "urgentStatus",
        "param_name": "urgentStatus",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.664553",
        "update_time": "2026-08-21T16:16:27.664565",
        "query_operator": "EQ"
    },
    {
        "id": 2090714636935634944,
        "creator": null,
        "updater": null,
        "order_no": 1,
        "query_id": 2090714636881108992,
        "field_code": "videoFileIds",
        "param_name": "videoFileIds",
        "value_type": "SINGLE",
        "create_time": "2026-08-21T16:16:27.702565",
        "update_time": "2026-08-21T16:16:27.702577",
        "query_operator": "EQ"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_relation
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_relation, $code_studio_baseline$
[
    {
        "id": -20260825090001,
        "label": "物模型",
        "creator": null,
        "updater": null,
        "model_id": -20260824164012,
        "order_no": 11,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-25T09:00:00",
        "join_column": "thing_model_id",
        "update_time": "2026-08-25T09:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "thingModel",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5020,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081902010,
        "label": "设备",
        "creator": null,
        "updater": null,
        "model_id": -2026081821001,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-19T02:00:00",
        "join_column": "device_id",
        "update_time": "2026-08-19T02:00:00",
        "form_visible": false,
        "list_visible": true,
        "relation_code": "device",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081820461,
        "label": "关联场景联动规则。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": "iot_alert_config_scene_rule",
        "create_time": "2026-08-18T20:40:00",
        "join_column": null,
        "update_time": "2026-08-18T20:40:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "sceneRules",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -2026081820401,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "alert_config_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "scene_rule_id"
    },
    {
        "id": -2026081820462,
        "label": "告警接收人。",
        "creator": null,
        "updater": null,
        "model_id": -2026081820402,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": "iot_alert_config_receive_user",
        "create_time": "2026-08-18T20:40:00",
        "join_column": null,
        "update_time": "2026-08-18T20:40:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "receiveUsers",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "alert_config_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "user_id"
    },
    {
        "id": 2090711411138371584,
        "label": "维修任务",
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T16:03:38.612754",
        "join_column": "repair_task_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "repairTask",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5018,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": 2090711411260006400,
        "label": "操作人员",
        "creator": null,
        "updater": null,
        "model_id": -2026081414901,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T16:03:38.641144",
        "join_column": "operator_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "operator",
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
        "id": -2026081416301,
        "label": "应用阈值规则的设备",
        "creator": null,
        "updater": null,
        "model_id": -5021,
        "order_no": 100,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T16:30:00",
        "join_column": "device_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "deviceTypeDO",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414702,
        "label": "故障上报来源",
        "creator": null,
        "updater": null,
        "model_id": -5018,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "malfunction_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "malfunction",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5017,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414953,
        "label": "维修处理记录",
        "creator": null,
        "updater": null,
        "model_id": -5018,
        "order_no": 101,
        "required": false,
        "mapped_by": "repairTask",
        "join_table": null,
        "create_time": "2026-08-14T14:59:00",
        "join_column": null,
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "repairRecords",
        "relation_type": "ONE_TO_MANY",
        "create_writable": true,
        "target_model_id": -2026081414901,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": 2090714637032103936,
        "label": "上报人",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T16:16:27.725266",
        "join_column": "reporter_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "reportUser",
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
        "id": 2090714637128572928,
        "label": "本次故障上报生成的维修任务",
        "creator": null,
        "updater": null,
        "model_id": -5017,
        "order_no": 102,
        "required": false,
        "mapped_by": "malfunction",
        "join_table": null,
        "create_time": "2026-08-21T16:16:27.748638",
        "join_column": null,
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "repairTasks",
        "relation_type": "ONE_TO_MANY",
        "create_writable": true,
        "target_model_id": -5018,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414710,
        "label": "产品分类",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "category_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "category",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5014,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414711,
        "label": "接入协议",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "protocol_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "protocol",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5016,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414712,
        "label": "产品物模型",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 102,
        "required": false,
        "mapped_by": null,
        "join_table": "iot_product_thing_model",
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-25T11:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "thingModels",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5020,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "product_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "thing_model_id"
    },
    {
        "id": -2026081414713,
        "label": "所属项目",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 103,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "project_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "project",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5015,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414714,
        "label": "产品下的设备",
        "creator": null,
        "updater": null,
        "model_id": -5013,
        "order_no": 104,
        "required": false,
        "mapped_by": "product",
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "devices",
        "relation_type": "ONE_TO_MANY",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414715,
        "label": "关联 IoT 设备",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "device_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "device",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414716,
        "label": "处理人",
        "creator": null,
        "updater": null,
        "model_id": -5012,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "processor_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "processor",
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
        "id": -2026081414717,
        "label": "所属保养计划",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 100,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "maintenance_plan_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "maintenancePlan",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5010,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414718,
        "label": "实际开始保养的用户",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "started_by",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "startedBy",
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
        "id": -2026081414719,
        "label": "完成保养的用户",
        "creator": null,
        "updater": null,
        "model_id": -5011,
        "order_no": 102,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "completed_by",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "completedBy",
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
        "id": -2026081414720,
        "label": "需要保养的设备",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 100,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "device_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "device",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414721,
        "label": "已生成的保养任务",
        "creator": null,
        "updater": null,
        "model_id": -5010,
        "order_no": 101,
        "required": false,
        "mapped_by": "maintenancePlan",
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "tasks",
        "relation_type": "ONE_TO_MANY",
        "create_writable": true,
        "target_model_id": -5011,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414722,
        "label": "项目",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "project_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "project",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5015,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414724,
        "label": "巡检路线",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 102,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "patrol_route_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "patrolRoute",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5008,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414725,
        "label": "巡检计划",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 103,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "patrol_plan_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "patrolPlan",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5006,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414726,
        "label": "本次任务需要巡检的点位",
        "creator": null,
        "updater": null,
        "model_id": -5009,
        "order_no": 104,
        "required": false,
        "mapped_by": null,
        "join_table": "iot_patrol_point_iot_patrol_task",
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "patrolPoints",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5007,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "iot_patrol_task_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "iot_patrol_point_id"
    },
    {
        "id": -2026081414727,
        "label": "路线上的巡检点。",
        "creator": null,
        "updater": null,
        "model_id": -5008,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": "patrol_route_route_point_mapping",
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-14T16:40:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "routePoints",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5007,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "patrol_route_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "iot_patrol_point_id"
    },
    {
        "id": -2026081414728,
        "label": "关联的巡检路线",
        "creator": null,
        "updater": null,
        "model_id": -5007,
        "order_no": 100,
        "required": false,
        "mapped_by": "routePoints",
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "routes",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5008,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414729,
        "label": "设备",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "device_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "device",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414730,
        "label": "巡检路线",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 101,
        "required": true,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "route_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "route",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5008,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414731,
        "label": "项目",
        "creator": null,
        "updater": null,
        "model_id": -5006,
        "order_no": 102,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "project_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "project",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5015,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414732,
        "label": "关联设备",
        "creator": null,
        "updater": null,
        "model_id": -5005,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "device_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "device",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414738,
        "label": "设备分类",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": "device_category_mapping",
        "create_time": "2026-08-14T14:57:00",
        "join_column": null,
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "categories",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5003,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "device_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "iot_device_category_do_id"
    },
    {
        "id": -2026081414739,
        "label": "所属产品",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "product_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "product",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5013,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414742,
        "label": "所属地区",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 104,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "area_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "area",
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
        "id": -2026081414743,
        "label": "所属项目",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 105,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "project_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "project",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5015,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -20260825100001,
        "label": "设备直接物模型",
        "creator": null,
        "updater": null,
        "model_id": -5002,
        "order_no": 106,
        "required": false,
        "mapped_by": null,
        "join_table": "iot_device_thing_model",
        "create_time": "2026-08-25T10:00:00",
        "join_column": null,
        "update_time": "2026-08-25T11:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "thingModels",
        "relation_type": "MANY_TO_MANY",
        "create_writable": true,
        "target_model_id": -5020,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": "device_id",
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": "thing_model_id"
    },
    {
        "id": -2026081414744,
        "label": "目标设备",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "device_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "device",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414745,
        "label": "目标物模型",
        "creator": null,
        "updater": null,
        "model_id": -5001,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "thing_model_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "thingModel",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5020,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414746,
        "label": "关联 IoT 设备",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 100,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "device_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "device",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5002,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081414747,
        "label": "处理人",
        "creator": null,
        "updater": null,
        "model_id": -5000,
        "order_no": 101,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-14T14:57:00",
        "join_column": "processor_id",
        "update_time": "2026-08-25T12:00:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "processor",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dictionary
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dictionary, $code_studio_baseline$
[
    {
        "id": -2026082010001,
        "name": "巡检计划周期",
        "status": 1,
        "creator": null,
        "updater": null,
        "create_time": "2026-08-20T10:00:00",
        "update_time": "2026-08-20T10:00:00",
        "enum_storage": "NAME",
        "generate_enum": false,
        "owner_model_id": -5006,
        "dictionary_code": "iot_patrol_plan_cycle_type",
        "enum_class_name": null
    },
    {
        "id": -2026081902006,
        "name": "IoT 工单类型",
        "status": 1,
        "creator": null,
        "updater": null,
        "create_time": "2026-08-19T02:02:00",
        "update_time": "2026-08-19T02:02:00",
        "enum_storage": "NAME",
        "generate_enum": true,
        "owner_model_id": -2026081821001,
        "dictionary_code": "iot_work_order_type",
        "enum_class_name": "IotWorkOrderType"
    },
    {
        "id": -2026081902005,
        "name": "IoT 故障告警处理状态",
        "status": 1,
        "creator": null,
        "updater": null,
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": "NAME",
        "generate_enum": true,
        "owner_model_id": -5000,
        "dictionary_code": "iot_fault_alarm_process_status",
        "enum_class_name": "IotFaultAlarmProcessStatus"
    },
    {
        "id": -2026081902004,
        "name": "IoT 故障告警状态",
        "status": 1,
        "creator": null,
        "updater": null,
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": "NAME",
        "generate_enum": true,
        "owner_model_id": -5000,
        "dictionary_code": "iot_fault_alarm_status",
        "enum_class_name": "IotFaultAlarmStatus"
    },
    {
        "id": -2026081902003,
        "name": "IoT 故障告警等级",
        "status": 1,
        "creator": null,
        "updater": null,
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": "NAME",
        "generate_enum": true,
        "owner_model_id": -5000,
        "dictionary_code": "iot_fault_alarm_level",
        "enum_class_name": "IotFaultAlarmLevel"
    },
    {
        "id": -2026081902002,
        "name": "IoT 工单状态",
        "status": 1,
        "creator": null,
        "updater": null,
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": "ORDINAL",
        "generate_enum": true,
        "owner_model_id": -2026081821001,
        "dictionary_code": "iot_work_order_status",
        "enum_class_name": "IotWorkOrderStatus"
    },
    {
        "id": -2026081902001,
        "name": "IoT 物模型功能类型",
        "status": 1,
        "creator": null,
        "updater": null,
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "enum_storage": "NAME",
        "generate_enum": false,
        "owner_model_id": -5020,
        "dictionary_code": "iot_thing_model_type",
        "enum_class_name": "IotThingModelType"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dictionary_item
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dictionary_item, $code_studio_baseline$
[
    {
        "id": -2026082010101,
        "label": "日",
        "value": "day",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "enum_name": null,
        "create_time": "2026-08-20T10:00:00",
        "update_time": "2026-08-20T10:00:00",
        "dictionary_id": -2026082010001
    },
    {
        "id": -2026082010102,
        "label": "周",
        "value": "week",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "enum_name": null,
        "create_time": "2026-08-20T10:00:00",
        "update_time": "2026-08-20T10:00:00",
        "dictionary_id": -2026082010001
    },
    {
        "id": -2026082010103,
        "label": "月",
        "value": "month",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "enum_name": null,
        "create_time": "2026-08-20T10:00:00",
        "update_time": "2026-08-20T10:00:00",
        "dictionary_id": -2026082010001
    },
    {
        "id": -2026082010104,
        "label": "季度",
        "value": "quarter",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "enum_name": null,
        "create_time": "2026-08-20T10:00:00",
        "update_time": "2026-08-20T10:00:00",
        "dictionary_id": -2026082010001
    },
    {
        "id": -2026082010105,
        "label": "年度",
        "value": "year",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "enum_name": null,
        "create_time": "2026-08-20T10:00:00",
        "update_time": "2026-08-20T10:00:00",
        "dictionary_id": -2026082010001
    },
    {
        "id": -2026081904001,
        "label": "保养工单",
        "value": "MAINTENANCE",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "enum_name": "MAINTENANCE",
        "create_time": "2026-08-19T02:02:00",
        "update_time": "2026-08-19T02:02:00",
        "dictionary_id": -2026081902006
    },
    {
        "id": -2026081904002,
        "label": "维修工单",
        "value": "REPAIR",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "enum_name": "REPAIR",
        "create_time": "2026-08-19T02:02:00",
        "update_time": "2026-08-19T02:02:00",
        "dictionary_id": -2026081902006
    },
    {
        "id": -2026081904003,
        "label": "巡检工单",
        "value": "PATROL",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "enum_name": "PATROL",
        "create_time": "2026-08-19T02:02:00",
        "update_time": "2026-08-19T02:02:00",
        "dictionary_id": -2026081902006
    },
    {
        "id": -2026081904004,
        "label": "故障工单",
        "value": "MALFUNCTION",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "enum_name": "MALFUNCTION",
        "create_time": "2026-08-19T02:02:00",
        "update_time": "2026-08-19T02:02:00",
        "dictionary_id": -2026081902006
    },
    {
        "id": -2026081903003,
        "label": "未处理",
        "value": "PENDING",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "enum_name": "PENDING",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902005
    },
    {
        "id": -2026081903004,
        "label": "处理中",
        "value": "PROCESSING",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "enum_name": "PROCESSING",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902005
    },
    {
        "id": -2026081903005,
        "label": "已处理",
        "value": "PROCESSED",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "enum_name": "PROCESSED",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902005
    },
    {
        "id": -2026081903006,
        "label": "告警中",
        "value": "ACTIVE",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "enum_name": "ACTIVE",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902004
    },
    {
        "id": -2026081903007,
        "label": "已恢复",
        "value": "RECOVERED",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "enum_name": "RECOVERED",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902004
    },
    {
        "id": -2026081903008,
        "label": "已关闭",
        "value": "CLOSED",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "enum_name": "CLOSED",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902004
    },
    {
        "id": -2026081903001,
        "label": "严重",
        "value": "SERIOUS",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "enum_name": "SERIOUS",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902003
    },
    {
        "id": -2026081903002,
        "label": "一般",
        "value": "NORMAL",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "enum_name": "NORMAL",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902003
    },
    {
        "id": -2026081903012,
        "label": "待处理",
        "value": "0",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "enum_name": "PENDING",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902002
    },
    {
        "id": -2026081903013,
        "label": "处理中",
        "value": "1",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "enum_name": "PROCESSING",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902002
    },
    {
        "id": -2026081903014,
        "label": "已完成",
        "value": "2",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "enum_name": "COMPLETED",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902002
    },
    {
        "id": -2026081903015,
        "label": "已逾期",
        "value": "3",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 40,
        "enum_name": "OVERDUE",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902002
    },
    {
        "id": -2026081903016,
        "label": "已取消",
        "value": "4",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 50,
        "enum_name": "CANCELLED",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902002
    },
    {
        "id": -2026081903009,
        "label": "属性",
        "value": "1",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 10,
        "enum_name": "PROPERTY",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902001
    },
    {
        "id": -2026081903010,
        "label": "事件",
        "value": "2",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 20,
        "enum_name": "EVENT",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902001
    },
    {
        "id": -2026081903011,
        "label": "服务",
        "value": "3",
        "status": 1,
        "creator": null,
        "updater": null,
        "order_no": 30,
        "enum_name": "SERVICE",
        "create_time": "2026-08-19T02:00:00",
        "update_time": "2026-08-19T02:00:00",
        "dictionary_id": -2026081902001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608221230002,
        "kind": "STRUCTURE",
        "name": "物模型事件配置",
        "fields": [
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "dto_code": "iotThingEventSpec",
        "class_name": "IotThingEventSpec",
        "feature_id": -202608221200033,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-22T12:30:00",
        "description": "IoT 物模型事件配置。",
        "super_types": [
        ],
        "update_time": "2026-08-22T12:30:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608221230001,
        "kind": "STRUCTURE",
        "name": "物模型属性配置",
        "fields": [
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "dto_code": "iotThingPropertySpec",
        "class_name": "IotThingPropertySpec",
        "feature_id": -202608221200033,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-22T12:30:00",
        "description": "IoT 物模型属性配置。",
        "super_types": [
        ],
        "update_time": "2026-08-22T12:30:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086011,
        "kind": "STRUCTURE",
        "name": "IoT 设备状态计数",
        "fields": [
            {
                "name": "totalCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "总数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "onlineCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "在线数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "offlineCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "离线数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "heartbeatLostCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "心跳丢失数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "dataAbnormalCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "数据异常数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "unknownCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "未知数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceStatusCounts",
        "class_name": "IotDeviceStatusCounts",
        "feature_id": -202608221200032,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "设备状态聚合查询的内部计数。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086010,
        "kind": "STRUCTURE",
        "name": "IoT 消息趋势行",
        "fields": [
            {
                "name": "time",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "java.time.LocalDateTime"
                },
                "description": "时间",
                "nullability": "NON_NULL"
            },
            {
                "name": "count",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceMessageTrendRow",
        "class_name": "IotDeviceMessageTrendRow",
        "feature_id": -202608221200032,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "数据库消息趋势查询的内部行。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086009,
        "kind": "STRUCTURE",
        "name": "IoT 统计时间范围",
        "fields": [
            {
                "name": "start",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "java.time.LocalDateTime"
                },
                "description": "开始时间",
                "nullability": "NON_NULL"
            },
            {
                "name": "end",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "java.time.LocalDateTime"
                },
                "description": "结束时间",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotStatsTimeRange",
        "class_name": "IotStatsTimeRange",
        "feature_id": -202608221200032,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "统计查询的内部时间范围。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086008,
        "kind": "STRUCTURE",
        "name": "IoT 设备分布点输出",
        "fields": [
            {
                "name": "id",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "name",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "名称",
                "nullability": "NULLABLE"
            },
            {
                "name": "deviceKey",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "设备密钥",
                "nullability": "NULLABLE"
            },
            {
                "name": "productId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "产品编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "productName",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "产品名称",
                "nullability": "NULLABLE"
            },
            {
                "name": "categoryIds",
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
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "分类编号集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "categoryNames",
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
                "description": "分类名称集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "longitude",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "java.math.BigDecimal"
                },
                "description": "经度",
                "nullability": "NON_NULL"
            },
            {
                "name": "latitude",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "java.math.BigDecimal"
                },
                "description": "纬度",
                "nullability": "NON_NULL"
            },
            {
                "name": "address",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "地址",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceDistributionPointOutput",
        "class_name": "IotDeviceDistributionPointOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 地图设备分布点输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086007,
        "kind": "STRUCTURE",
        "name": "IoT 趋势点输出",
        "fields": [
            {
                "name": "timestamp",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "时间戳",
                "nullability": "NON_NULL"
            },
            {
                "name": "count",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotStatsTimePointOutput",
        "class_name": "IotStatsTimePointOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 消息趋势时间点输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086006,
        "kind": "STRUCTURE",
        "name": "IoT 消息统计输出",
        "fields": [
            {
                "name": "todayCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "今日数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "monthCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "本月数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceMessageStatsOutput",
        "class_name": "IotDeviceMessageStatsOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 设备消息量统计输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086005,
        "kind": "STRUCTURE",
        "name": "IoT 在线统计输出",
        "fields": [
            {
                "name": "currentOnlineCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "当前在线数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "yesterdayOnlineCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "昨日在线数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotOnlineStatsOutput",
        "class_name": "IotOnlineStatsOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 当前和昨日在线统计输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086004,
        "kind": "STRUCTURE",
        "name": "IoT 设备统计输出",
        "fields": [
            {
                "name": "totalCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "总数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "onlineCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "在线数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "offlineCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "离线数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "abnormalCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "异常数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "unknownCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "未知数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceStatsOutput",
        "class_name": "IotDeviceStatsOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 设备数量统计输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086003,
        "kind": "STRUCTURE",
        "name": "IoT 产品统计输出",
        "fields": [
            {
                "name": "totalCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "总数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "normalCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "正常数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "disabledCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "禁用数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotProductStatsOutput",
        "class_name": "IotProductStatsOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 产品数量统计输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086002,
        "kind": "STRUCTURE",
        "name": "IoT 统计总览输出",
        "fields": [
            {
                "name": "product",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotProductStatsOutput"
                },
                "description": "产品",
                "nullability": "NON_NULL"
            },
            {
                "name": "device",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotDeviceStatsOutput"
                },
                "description": "设备",
                "nullability": "NON_NULL"
            },
            {
                "name": "online",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotOnlineStatsOutput"
                },
                "description": "是否在线",
                "nullability": "NON_NULL"
            },
            {
                "name": "message",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotDeviceMessageStatsOutput"
                },
                "description": "消息",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotStatsOverviewOutput",
        "class_name": "IotStatsOverviewOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 仪表盘顶部统计输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210086001,
        "kind": "STRUCTURE",
        "name": "IoT 仪表盘统计输出",
        "fields": [
            {
                "name": "product",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotProductStatsOutput"
                },
                "description": "产品",
                "nullability": "NON_NULL"
            },
            {
                "name": "device",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotDeviceStatsOutput"
                },
                "description": "设备",
                "nullability": "NON_NULL"
            },
            {
                "name": "online",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotOnlineStatsOutput"
                },
                "description": "是否在线",
                "nullability": "NON_NULL"
            },
            {
                "name": "message",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotDeviceMessageStatsOutput"
                },
                "description": "消息",
                "nullability": "NON_NULL"
            },
            {
                "name": "messageTrend",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotStatsTimePointOutput"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "消息趋势",
                "nullability": "NON_NULL"
            },
            {
                "name": "deviceDistribution",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotDeviceDistributionPointOutput"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "设备分布",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDashboardStatsOutput",
        "class_name": "IotDashboardStatsOutput",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 仪表盘完整统计输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085010,
        "kind": "STRUCTURE",
        "name": "同比环比阈值",
        "fields": [
            {
                "name": "mom",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "环比",
                "nullability": "NULLABLE"
            },
            {
                "name": "momElectric",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "用电量环比",
                "nullability": "NULLABLE"
            },
            {
                "name": "momWater",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "用水量环比",
                "nullability": "NULLABLE"
            },
            {
                "name": "momBalance",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "余额环比",
                "nullability": "NULLABLE"
            },
            {
                "name": "yoy",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "同比",
                "nullability": "NULLABLE"
            },
            {
                "name": "yoyElectric",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "用电量同比",
                "nullability": "NULLABLE"
            },
            {
                "name": "yoyWater",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "用水量同比",
                "nullability": "NULLABLE"
            },
            {
                "name": "yoyBalance",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "余额同比",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotThresholdCalculation",
        "class_name": "IotThresholdCalculation",
        "feature_id": -202608221200034,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "同比和环比阈值配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085009,
        "kind": "STRUCTURE",
        "name": "S7 数据区配置",
        "fields": [
            {
                "name": "area",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "area"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "S7 数据区",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "areaNumber",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "areaNumber"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "S7 数据区编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "byteOffset",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "byteOffset"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "字节偏移量",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "bitOffset",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "bitOffset"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "位偏移量",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "s7ProtocolConfig",
        "class_name": "S7ProtocolConfig",
        "feature_id": -202608221200033,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "S7 数据区配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085008,
        "kind": "STRUCTURE",
        "name": "Modbus 寄存器配置",
        "fields": [
            {
                "name": "offset",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "offset"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "偏移量",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "modbusProtocolConfig",
        "class_name": "ModbusProtocolConfig",
        "feature_id": -202608221200033,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "Modbus 寄存器配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085007,
        "kind": "STRUCTURE",
        "name": "物模型协议配置",
        "fields": [
            {
                "name": "modbus",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.thing.generated.dto.ModbusProtocolConfig"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "modbus"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "Modbus 配置",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "s7",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.thing.generated.dto.S7ProtocolConfig"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "s7"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "S7 配置",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotThingProtocolSpec",
        "class_name": "IotThingProtocolSpec",
        "feature_id": -202608221200033,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "IoT 物模型协议配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085006,
        "kind": "STRUCTURE",
        "name": "物模型服务配置",
        "fields": [
            {
                "name": "value",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "value"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "值",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotThingServiceSpec",
        "class_name": "IotThingServiceSpec",
        "feature_id": -202608221200033,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "IoT 物模型服务配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085005,
        "kind": "STRUCTURE",
        "name": "场景联动动作",
        "fields": [
            {
                "name": "type",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "类型",
                "nullability": "NON_NULL"
            },
            {
                "name": "productId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "产品编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "deviceId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "设备编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "identifier",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "标识符",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "params",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "参数集合",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "alertConfigId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "告警配置编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotSceneRuleAction",
        "class_name": "IotSceneRuleAction",
        "feature_id": -202608221200031,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "场景联动执行动作。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085004,
        "kind": "STRUCTURE",
        "name": "场景联动条件",
        "fields": [
            {
                "name": "type",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "类型",
                "nullability": "NON_NULL"
            },
            {
                "name": "productId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "产品编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "deviceId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "设备编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "identifier",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "标识符",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "operator",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "运算符",
                "nullability": "NON_NULL"
            },
            {
                "name": "param",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "参数",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotSceneRuleCondition",
        "class_name": "IotSceneRuleCondition",
        "feature_id": -202608221200031,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "场景联动附加条件。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085003,
        "kind": "STRUCTURE",
        "name": "场景联动触发器",
        "fields": [
            {
                "name": "type",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "类型",
                "nullability": "NON_NULL"
            },
            {
                "name": "productId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "产品编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "deviceId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "设备编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "identifier",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "标识符",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "operator",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "运算符",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "value",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "值",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "cronExpression",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "Cron 表达式",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "conditionGroups",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.iot.rule.generated.dto.IotSceneRuleCondition"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "条件组集合",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_LIST"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotSceneRuleTrigger",
        "class_name": "IotSceneRuleTrigger",
        "feature_id": -202608221200031,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "场景联动触发器配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085002,
        "kind": "STRUCTURE",
        "name": "IoT 规则表达式组",
        "fields": [
            {
                "name": "operator",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.rule.IotRuleGroupOperator"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "operator"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "运算符",
                "nullability": "NON_NULL"
            },
            {
                "name": "children",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.rule.IotRuleExpression"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "children"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "子节点集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "threshold",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "threshold"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "阈值",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "min",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "min"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "最小值",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "max",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "max"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "最大值",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotRuleGroup",
        "class_name": "IotRuleGroup",
        "feature_id": -202608221200031,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "IoT 规则中的组合表达式。",
        "super_types": [
            {
                "nullable": false,
                "arguments": [
                ],
                "qualifiedName": "site.addzero.biz.iot.rule.IotRuleExpression"
            }
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210085001,
        "kind": "STRUCTURE",
        "name": "IoT 规则条件",
        "fields": [
            {
                "name": "subject",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "subject"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "主题",
                "nullability": "NON_NULL"
            },
            {
                "name": "field",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "field"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "字段",
                "nullability": "NON_NULL"
            },
            {
                "name": "operator",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.rule.IotRuleOperator"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "operator"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "运算符",
                "nullability": "NON_NULL"
            },
            {
                "name": "value",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Any"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "value"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "值",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "values",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": true,
                            "arguments": [
                            ],
                            "qualifiedName": "kotlin.Any"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "values"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "值集合",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_LIST"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotRuleCondition",
        "class_name": "IotRuleCondition",
        "feature_id": -202608221200031,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:40:00",
        "description": "IoT 规则中的单个字段条件。",
        "super_types": [
            {
                "nullable": false,
                "arguments": [
                ],
                "qualifiedName": "site.addzero.biz.iot.rule.IotRuleExpression"
            }
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210083002,
        "kind": "INPUT",
        "name": "完成故障预警处理输入",
        "fields": [
            {
                "name": "processDescription",
                "schema": {
                    "type": "string",
                    "description": "处理描述。"
                },
                "description": "处理描述。",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "处理描述不能为空"
                    }
                ]
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "powerFaultPredictionProcessInput",
        "class_name": "PowerFaultPredictionProcessInput",
        "feature_id": -202608221200026,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:20:00",
        "description": "完成故障预警处理时提交的说明。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210082002,
        "kind": "STRUCTURE",
        "name": "完成保养任务输入",
        "fields": [
            {
                "name": "maintenanceTaskId",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "保养任务编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "version",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "版本号",
                "nullability": "NON_NULL"
            },
            {
                "name": "maintenanceResult",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "保养结果",
                "nullability": "NON_NULL"
            },
            {
                "name": "handleContent",
                "kotlinType": {
                    "nullable": true,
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
                "description": "处理内容",
                "nullability": "NULLABLE"
            },
            {
                "name": "images",
                "kotlinType": {
                    "nullable": true,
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
                "description": "图片集合",
                "nullability": "NULLABLE"
            },
            {
                "name": "videos",
                "kotlinType": {
                    "nullable": true,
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
                "description": "视频集合",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotMaintenanceTaskCompleteInput",
        "class_name": "IotMaintenanceTaskCompleteInput",
        "feature_id": -202608221200025,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:10:00",
        "description": "完成保养任务时提交的结果和附件。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210082001,
        "kind": "STRUCTURE",
        "name": "保养任务分页输入",
        "fields": [
            {
                "name": "keyword",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "关键词",
                "nullability": "NULLABLE"
            },
            {
                "name": "taskStatus",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus"
                },
                "description": "任务状态",
                "nullability": "NULLABLE"
            },
            {
                "name": "maintenancePlanId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "保养计划编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "pageNo",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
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
                "description": "每页数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotMaintenanceTaskPageInput",
        "class_name": "IotMaintenanceTaskPageInput",
        "feature_id": -202608221200025,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T03:10:00",
        "description": "保养任务分页和筛选输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070017,
        "kind": "STRUCTURE",
        "name": "设备拓扑树图",
        "fields": [
            {
                "name": "devices",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.device.generated.entity.IotDevice"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "设备集合",
                "nullability": "NON_NULL"
            },
            {
                "name": "relations",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.platform.persistence.model.BaseNodeRelation"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "拓扑关系。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "deviceTopologyTreeGraph",
        "class_name": "DeviceTopologyTreeGraph",
        "feature_id": -202608221200017,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "拓扑树构建使用的实体图。",
        "super_types": [
        ],
        "update_time": "2026-08-26T10:02:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070016,
        "kind": "OUTPUT",
        "name": "设备拓扑树节点输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "string",
                    "description": "树节点编号。"
                },
                "description": "树节点编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "pid",
                "schema": {
                    "type": "string",
                    "description": "父树节点编号。"
                },
                "description": "父树节点编号。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "节点名称。"
                },
                "description": "节点名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "deviceId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "实际设备编号。"
                },
                "description": "实际设备编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "parentDeviceId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "父设备编号。"
                },
                "description": "父设备编号。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "categories",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotDeviceCategory"
                        }
                    },
                    "description": "设备分类。"
                },
                "description": "设备分类。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_LIST"
                }
            },
            {
                "name": "canDeleteFlag",
                "schema": {
                    "type": "boolean",
                    "description": "是否允许删除。"
                },
                "description": "是否允许删除。",
                "nullability": "NON_NULL"
            },
            {
                "name": "canAddRuleFlag",
                "schema": {
                    "type": "boolean",
                    "description": "是否允许添加规则。"
                },
                "description": "是否允许添加规则。",
                "nullability": "NON_NULL"
            },
            {
                "name": "selectable",
                "schema": {
                    "type": "boolean",
                    "description": "是否可选。"
                },
                "description": "是否可选。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "BOOLEAN",
                    "value": "true"
                }
            },
            {
                "name": "deviceKey",
                "schema": {
                    "type": "string",
                    "description": "设备唯一标识。"
                },
                "description": "设备唯一标识。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "serialNumber",
                "schema": {
                    "type": "string",
                    "description": "设备序列号。"
                },
                "description": "设备序列号。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "deviceWorkStatus",
                "schema": {
                    "type": "string",
                    "description": "设备工作状态。"
                },
                "description": "设备工作状态。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "limitCurrent",
                "schema": {
                    "type": "number",
                    "format": "double",
                    "description": "节点限值电流。"
                },
                "description": "节点限值电流。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "address",
                "schema": {
                    "type": "string",
                    "description": "设备详细地址。"
                },
                "description": "设备详细地址。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "breadcrumbs",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "string"
                    },
                    "description": "名称面包屑。"
                },
                "description": "名称面包屑。",
                "nullability": "NON_NULL"
            },
            {
                "name": "breadcrumbIds",
                "schema": {
                    "type": "array",
                    "items": {
                        "type": "integer",
                        "format": "int64"
                    },
                    "description": "设备编号面包屑。"
                },
                "description": "设备编号面包屑。",
                "nullability": "NON_NULL"
            },
            {
                "name": "children",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "deviceTreeNodeOutput"
                        }
                    },
                    "description": "子节点。"
                },
                "description": "子节点。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_LIST"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "deviceTreeNodeOutput",
        "class_name": "DeviceTreeNodeOutput",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备拓扑树节点输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070015,
        "kind": "INPUT",
        "name": "快速拓扑输入",
        "fields": [
            {
                "name": "rulePlanId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "规则方案编号。"
                },
                "description": "规则方案编号。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "fastTopologyInput",
        "class_name": "FastTopologyInput",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "快速创建设备供电拓扑输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070014,
        "kind": "STRUCTURE",
        "name": "设备拓扑节点保存输入",
        "fields": [
            {
                "name": "rulePlanId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "规则方案编号",
                "nullability": "NULLABLE"
            },
            {
                "name": "deviceId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "设备编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "categoryId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "分类编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "nodeType",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "节点类型",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "deviceIds",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "设备编号集合",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "name",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "名称",
                "nullability": "NULLABLE"
            },
            {
                "name": "pid",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "父树节点编号",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "limitCurrent",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "当前限制值",
                "nullability": "NULLABLE"
            },
            {
                "name": "relation",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "关联",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "deviceTopologyNodeSaveInput",
        "class_name": "DeviceTopologyNodeSaveInput",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备供电拓扑节点保存输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070013,
        "kind": "OUTPUT",
        "name": "设备拓扑节点输出",
        "fields": [
            {
                "name": "device",
                "schema": {
                    "typeRef": {
                        "dtoCode": "",
                        "modelCode": "iotDevice"
                    },
                    "description": "当前设备。"
                },
                "description": "当前设备。",
                "nullability": "NON_NULL"
            },
            {
                "name": "parentDevices",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotDevice"
                        }
                    },
                    "description": "上级设备。"
                },
                "description": "上级设备。",
                "nullability": "NON_NULL"
            },
            {
                "name": "childrenDevices",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotDevice"
                        }
                    },
                    "description": "下级设备。"
                },
                "description": "下级设备。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceTopologyNodeOutput",
        "class_name": "IotDeviceTopologyNodeOutput",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "IoT 设备拓扑节点输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070012,
        "kind": "OUTPUT",
        "name": "设备拓扑图输出",
        "fields": [
            {
                "name": "nodes",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "iotDeviceTopologyNodeOutput"
                        }
                    },
                    "description": "拓扑节点。"
                },
                "description": "拓扑节点。",
                "nullability": "NON_NULL"
            },
            {
                "name": "relations",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                        {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.platform.persistence.model.BaseNodeRelation"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.List"
                },
                "description": "拓扑关系。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotDeviceTopologyGraphOutput",
        "class_name": "IotDeviceTopologyGraphOutput",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "IoT 设备拓扑图输出。",
        "super_types": [
        ],
        "update_time": "2026-08-26T10:02:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070011,
        "kind": "STRUCTURE",
        "name": "设备导入完成通知",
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
                "name": "importedDeviceCount",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "已导入设备数量",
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
        "dto_code": "iotDeviceImportCompletedNotification",
        "class_name": "IotDeviceImportCompletedNotification",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备 Excel 导入成功后的通知事件。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070010,
        "kind": "STRUCTURE",
        "name": "设备导入产品",
        "fields": [
            {
                "name": "id",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "编号",
                "nullability": "NON_NULL"
            },
            {
                "name": "name",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "名称",
                "nullability": "NULLABLE"
            },
            {
                "name": "protocolType",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Int"
                },
                "description": "协议类型",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceImportProduct",
        "class_name": "IotDeviceImportProduct",
        "feature_id": -202608221200017,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备导入使用的产品快照。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070009,
        "kind": "STRUCTURE",
        "name": "设备 Excel 导入目录",
        "fields": [
            {
                "name": "categoriesByPath",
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
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.entity.IotDeviceCategory"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "description": "按路径分组的分类",
                "nullability": "NON_NULL"
            },
            {
                "name": "productsByName",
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
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.IotDeviceImportProduct"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "description": "按名称分组的产品",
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
        "dto_code": "iotDeviceExcelCatalog",
        "class_name": "IotDeviceExcelCatalog",
        "feature_id": -202608221200017,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备 Excel 导入使用的目录快照。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070008,
        "kind": "STRUCTURE",
        "name": "设备三维展示配置",
        "fields": [
            {
                "name": "x",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "X 坐标",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "y",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "Y 坐标",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "z",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "Z 坐标",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "angle",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "角度",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "moduleName",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "description": "模块名称",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceDisplay3dConfig",
        "class_name": "IotDeviceDisplay3DConfig",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备三维展示配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070007,
        "kind": "STRUCTURE",
        "name": "设备二维展示配置",
        "fields": [
            {
                "name": "x",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "X 坐标",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "y",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "Y 坐标",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "height",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "高度",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "width",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Double"
                },
                "description": "宽度",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceDisplay2dConfig",
        "class_name": "IotDeviceDisplay2DConfig",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备二维展示配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070006,
        "kind": "STRUCTURE",
        "name": "设备展示配置",
        "fields": [
            {
                "name": "twoDimensional",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.IotDeviceDisplay2DConfig"
                },
                "description": "二维配置",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "threeDimensional",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.IotDeviceDisplay3DConfig"
                },
                "description": "三维配置",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "extensions",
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
                            ],
                            "qualifiedName": "tools.jackson.databind.JsonNode"
                        }
                    ],
                    "qualifiedName": "kotlin.collections.Map"
                },
                "annotations": [
                    {
                        "arguments": [
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonAnyGetter",
                        "useSiteTarget": "GET"
                    }
                ],
                "description": "扩展配置",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_MAP"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceDisplayConfig",
        "class_name": "IotDeviceDisplayConfig",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
            {
                "arguments": [
                    {
                        "kind": "CLASS",
                        "name": "using",
                        "value": "site.addzero.biz.iot.device.IotDeviceDisplayConfigDeserializer"
                    }
                ],
                "qualifiedName": "tools.jackson.databind.annotation.JsonDeserialize"
            }
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备二维和三维展示配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070005,
        "kind": "STRUCTURE",
        "name": "S7 连接配置",
        "fields": [
            {
                "name": "ip",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "ip"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "IP 地址",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "port",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "port"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "端口",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "plcType",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "iot_s7_plc_type"
                            }
                        ],
                        "qualifiedName": "site.addzero.dictionary.translation.Dict",
                        "useSiteTarget": "GET"
                    },
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "plcType"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "PLC 类型",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "s7ConnectionConfig",
        "class_name": "S7ConnectionConfig",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "S7 PLC 连接参数。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070004,
        "kind": "STRUCTURE",
        "name": "Modbus 连接配置",
        "fields": [
            {
                "name": "host",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "host"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "主机地址",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "port",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "port"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "端口",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "unitId",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "unitId"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "Modbus 单元 ID",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "baseAddress",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.String"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "baseAddress"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "基础地址",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "modbusConnectionConfig",
        "class_name": "ModbusConnectionConfig",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "Modbus TCP 连接参数。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070003,
        "kind": "STRUCTURE",
        "name": "设备协议连接配置",
        "fields": [
            {
                "name": "modbus",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.ModbusConnectionConfig"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "modbus"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "Modbus 配置",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "s7",
                "kotlinType": {
                    "nullable": true,
                    "arguments": [
                    ],
                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.S7ConnectionConfig"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "s7"
                            }
                        ],
                        "qualifiedName": "com.fasterxml.jackson.annotation.JsonProperty",
                        "useSiteTarget": "PARAM"
                    }
                ],
                "description": "S7 配置",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceConfig",
        "class_name": "IotDeviceConfig",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备协议连接配置。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070002,
        "kind": "INPUT",
        "name": "设备命令日志输入",
        "fields": [
            {
                "name": "deviceId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "设备编号。"
                },
                "description": "设备编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "thingModelId",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "物模型编号。"
                },
                "description": "物模型编号。",
                "nullability": "NULLABLE"
            },
            {
                "name": "protocolType",
                "schema": {
                    "type": "string",
                    "description": "协议类型。"
                },
                "description": "协议类型。",
                "nullability": "NULLABLE"
            },
            {
                "name": "requestParams",
                "schema": {
                    "type": "string",
                    "description": "请求参数。"
                },
                "description": "请求参数。",
                "nullability": "NULLABLE"
            },
            {
                "name": "success",
                "schema": {
                    "type": "boolean",
                    "description": "是否成功。"
                },
                "description": "是否成功。",
                "nullability": "NON_NULL"
            },
            {
                "name": "responseResult",
                "schema": {
                    "type": "string",
                    "description": "响应结果。"
                },
                "description": "响应结果。",
                "nullability": "NULLABLE"
            },
            {
                "name": "errorMessage",
                "schema": {
                    "type": "string",
                    "description": "错误信息。"
                },
                "description": "错误信息。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "iotDeviceCommandLogInput",
        "class_name": "IotDeviceCommandLogInput",
        "feature_id": -202608221200016,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "一次设备命令下发的日志内容。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210070001,
        "kind": "OUTPUT",
        "name": "设备节点类型树输出",
        "fields": [
            {
                "name": "code",
                "schema": {
                    "type": "string",
                    "description": "节点类型编码。"
                },
                "description": "设备分类类型编码。",
                "nullability": "NON_NULL"
            },
            {
                "name": "desc",
                "schema": {
                    "type": "string",
                    "description": "节点类型名称。"
                },
                "description": "设备分类类型名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "children",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "deviceNodeTypeTreeOutput"
                        }
                    },
                    "description": "下级节点类型。"
                },
                "description": "下级节点类型。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "EMPTY_LIST"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "deviceNodeTypeTreeOutput",
        "class_name": "DeviceNodeTypeTreeOutput",
        "feature_id": -202608221200017,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备供电拓扑节点类型树输出。",
        "super_types": [
        ],
        "update_time": "2026-08-26T09:15:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -2026082017351,
        "kind": "INPUT",
        "name": "故障告警处理人引用",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "处理人编号。"
                },
                "sourcePath": "id",
                "description": "处理人编号。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotFaultAlarmProcessorRef",
        "class_name": "IotFaultAlarmProcessorRef",
        "feature_id": -202608221200015,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-20T17:35:00",
        "description": "故障告警处理请求中的最小处理人引用。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -2026081821011,
        "kind": "VIEW",
        "name": "设备状态数量",
        "fields": [
            {
                "name": "total",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "设备总数。"
                },
                "sourcePath": "total",
                "description": "设备总数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "state0",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "未激活或未知状态设备数量。"
                },
                "sourcePath": "state0",
                "description": "未激活或未知状态设备数量。",
                "nullability": "NON_NULL"
            },
            {
                "name": "state1",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "完全正常设备数量。"
                },
                "sourcePath": "state1",
                "description": "完全正常设备数量。",
                "nullability": "NON_NULL"
            },
            {
                "name": "state2",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "真离线设备数量。"
                },
                "sourcePath": "state2",
                "description": "真离线设备数量。",
                "nullability": "NON_NULL"
            },
            {
                "name": "state3",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "心跳丢失设备数量。"
                },
                "sourcePath": "state3",
                "description": "心跳丢失设备数量。",
                "nullability": "NON_NULL"
            },
            {
                "name": "state4",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "数据异常设备数量。"
                },
                "sourcePath": "state4",
                "description": "数据异常设备数量。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "iotDeviceStatusCount",
        "class_name": "DeviceStatusCountView",
        "feature_id": -202608221200032,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-18T21:01:00",
        "description": "设备总数及各工作状态数量。",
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
        "id": -202608221100002,
        "name": "IoT 维修任务应用服务",
        "path": "/iot-repair-task",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotRepairTaskApplicationService",
        "feature_id": -202608221200030,
        "operations": [
            {
                "name": "创建维修任务",
                "path": "/iot-repair-task/create",
                "method": "POST",
                "callContext": true,
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotRepairTask"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotRepairTask"
                        }
                    },
                    "required": true
                },
                "operationCode": "createTask",
                "implementation": "GENERATED"
            },
            {
                "name": "查询维修任务",
                "path": "/iot-repair-task/get",
                "method": "GET",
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
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotRepairTask"
                        }
                    },
                    "required": false
                },
                "operationCode": "findTask",
                "implementation": "GENERATED"
            },
            {
                "name": "分页查询维修任务",
                "path": "/iot-repair-task/page",
                "method": "GET",
                "parameters": [
                    {
                        "name": "keyword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关键词"
                    },
                    {
                        "name": "taskStatus",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "任务状态"
                    },
                    {
                        "name": "malfunctionId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "故障上报编号"
                    },
                    {
                        "name": "pageNo",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "页码"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "每页条数"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "list",
                            "total"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "",
                                        "modelCode": "iotRepairTask"
                                    }
                                }
                            },
                            "total": {
                                "type": "integer",
                                "format": "int64"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findTaskPage",
                "implementation": "GENERATED"
            },
            {
                "name": "查询我的维修历史",
                "path": "/iot-repair-task/my-history",
                "method": "GET",
                "parameters": [
                    {
                        "name": "keyword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关键词"
                    },
                    {
                        "name": "taskStatus",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "任务状态"
                    },
                    {
                        "name": "malfunctionId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "故障上报编号"
                    },
                    {
                        "name": "pageNo",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "页码"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "每页条数"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "list",
                            "total"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "",
                                        "modelCode": "iotRepairTask"
                                    }
                                }
                            },
                            "total": {
                                "type": "integer",
                                "format": "int64"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findMyHistory",
                "implementation": "GENERATED"
            },
            {
                "name": "维修任务退回待处理",
                "path": "/iot-repair-task/mark-pending",
                "method": "PUT",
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
                        "name": "version",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "版本号"
                    },
                    {
                        "name": "handleContent",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "处理内容"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "markTaskPending",
                "implementation": "GENERATED"
            },
            {
                "name": "维修任务标记处理中",
                "path": "/iot-repair-task/mark-processing",
                "method": "PUT",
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
                        "name": "version",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "版本号"
                    },
                    {
                        "name": "handleContent",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "处理内容"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "markTaskProcessing",
                "implementation": "GENERATED"
            },
            {
                "name": "维修任务标记已完成",
                "path": "/iot-repair-task/mark-completed",
                "method": "PUT",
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
                        "name": "version",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "版本号"
                    },
                    {
                        "name": "handleContent",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "处理内容"
                    },
                    {
                        "name": "handleFileIds",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "处理文件编号"
                    },
                    {
                        "name": "repairImages",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "维修图片"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "markTaskCompleted",
                "implementation": "GENERATED"
            },
            {
                "name": "维修任务标记已取消",
                "path": "/iot-repair-task/mark-cancelled",
                "method": "PUT",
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
                        "name": "version",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "版本号"
                    },
                    {
                        "name": "handleContent",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "处理内容"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "markTaskCancelled",
                "implementation": "GENERATED"
            }
        ],
        "create_time": "2026-08-22T11:00:00",
        "description": "维修任务查询、处理记录和状态流转。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotRepairTaskApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608221100001,
        "name": "IoT 故障上报应用服务",
        "path": "/iot-malfunction",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotMalfunctionApplicationService",
        "feature_id": -202608221200029,
        "operations": [
            {
                "name": "创建故障上报",
                "path": "/iot-malfunction/create",
                "method": "POST",
                "callContext": true,
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotMalfunction"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotMalfunction"
                        }
                    },
                    "required": true
                },
                "operationCode": "createMalfunction",
                "implementation": "GENERATED"
            },
            {
                "name": "查询故障上报",
                "path": "/iot-malfunction/get",
                "method": "GET",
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
                        "typeRef": {
                            "dtoCode": "",
                            "modelCode": "iotMalfunction"
                        }
                    },
                    "required": false
                },
                "operationCode": "findMalfunction",
                "implementation": "GENERATED"
            },
            {
                "name": "分页查询故障上报",
                "path": "/iot-malfunction/page",
                "method": "GET",
                "parameters": [
                    {
                        "name": "keyword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关键词"
                    },
                    {
                        "name": "pageNo",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "页码"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "每页条数"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "list",
                            "total"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "",
                                        "modelCode": "iotMalfunction"
                                    }
                                }
                            },
                            "total": {
                                "type": "integer",
                                "format": "int64"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "findMalfunctionPage",
                "implementation": "GENERATED"
            },
            {
                "name": "故障上报标记待处理",
                "path": "/iot-malfunction/mark-pending",
                "method": "PUT",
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
                "operationCode": "markMalfunctionPending",
                "implementation": "GENERATED"
            },
            {
                "name": "故障上报标记处理中",
                "path": "/iot-malfunction/mark-processing",
                "method": "PUT",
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
                "operationCode": "markMalfunctionProcessing",
                "implementation": "GENERATED"
            },
            {
                "name": "故障上报标记已处理",
                "path": "/iot-malfunction/mark-processed",
                "method": "PUT",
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
                "operationCode": "markMalfunctionProcessed",
                "implementation": "GENERATED"
            },
            {
                "name": "故障上报标记已取消",
                "path": "/iot-malfunction/mark-cancelled",
                "method": "PUT",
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
                "operationCode": "markMalfunctionCancelled",
                "implementation": "GENERATED"
            }
        ],
        "create_time": "2026-08-22T11:00:00",
        "description": "故障上报、查询和状态流转。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotMalfunctionApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210086101,
        "name": "IoT 仪表盘统计服务",
        "path": "/iot/stats-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotStatsService",
        "feature_id": -202608221200032,
        "operations": [
            {
                "name": "查询仪表盘统计",
                "path": "/iot/stats-domain/dashboard",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "startTime",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "开始时间"
                    },
                    {
                        "name": "endTime",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "结束时间"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "iotDashboardStatsOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "dashboard",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询统计总览",
                "path": "/iot/stats-domain/overview",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "iotStatsOverviewOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "overview",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询消息趋势",
                "path": "/iot/stats-domain/message-trend",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "startTime",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "开始时间"
                    },
                    {
                        "name": "endTime",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "结束时间"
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
                                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotStatsTimePointOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "messageTrend",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询设备分布",
                "path": "/iot/stats-domain/device-distribution",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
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
                                    "qualifiedName": "site.addzero.biz.iot.stats.generated.dto.IotDeviceDistributionPointOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "deviceDistribution",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T03:50:00",
        "description": "IoT 产品、设备、消息和分布统计。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotStatsApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210084102,
        "name": "IoT 维修通知发布器",
        "path": "/iot/repair-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotRepairNotificationPublisher",
        "feature_id": -202608221200030,
        "operations": [
            {
                "name": "发布维修任务通知",
                "path": "/iot/repair-domain/notification/publish",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "task",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "任务"
                    },
                    {
                        "name": "status",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "状态"
                    },
                    {
                        "name": "actionText",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作说明"
                    },
                    {
                        "name": "handleContent",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "处理内容"
                    },
                    {
                        "name": "handleTime",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "java.time.LocalDateTime"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "处理时间"
                    },
                    {
                        "name": "operatorName",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "操作人姓名"
                    },
                    {
                        "name": "dispatcherName",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "派单人姓名"
                    }
                ],
                "suspending": false,
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int64"
                    },
                    "required": false
                },
                "operationCode": "publish",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T03:30:00",
        "description": "通过消息中心发布维修任务通知。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotRepairNotificationPublisher",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210083101,
        "name": "故障预警应用服务",
        "path": "/ai/power/fault-prediction",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "PowerFaultPredictionApplicationService",
        "feature_id": -202608221200026,
        "operations": [
            {
                "name": "开始处理故障预警",
                "path": "/ai/power/fault-prediction/start-processing",
                "method": "PUT",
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
                "operationCode": "startProcessing"
            },
            {
                "name": "完成故障预警处理",
                "path": "/ai/power/fault-prediction/process",
                "method": "PUT",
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
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "powerFaultPredictionProcessInput"
                        }
                    },
                    "required": true
                },
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "process"
            }
        ],
        "create_time": "2026-08-21T03:20:00",
        "description": "故障预警处理状态流转。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "powerFaultPredictionApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210082102,
        "name": "IoT 保养通知发布器",
        "path": "/iot/maintenance-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotMaintenanceNotificationPublisher",
        "feature_id": -202608221200025,
        "operations": [
            {
                "name": "发布保养任务通知",
                "path": "/iot/maintenance-domain/notification/publish",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "task",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "任务"
                    },
                    {
                        "name": "actionText",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作说明"
                    },
                    {
                        "name": "maintenanceTypeText",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "保养类型说明"
                    }
                ],
                "suspending": false,
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int32"
                    },
                    "required": true
                },
                "operationCode": "publish",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T03:10:00",
        "description": "向保养角色发布任务消息。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotMaintenanceNotificationPublisher",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210082101,
        "name": "IoT 保养应用服务",
        "path": "/iot/maintenance-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotMaintenanceService",
        "feature_id": -202608221200024,
        "operations": [
            {
                "name": "创建保养计划",
                "path": "/iot/maintenance-domain/plan/create",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "plan",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.maintenance.generated.entity.IotMaintenancePlan"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "保养计划"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.maintenance.generated.entity.IotMaintenancePlan"
                        }
                    },
                    "required": true
                },
                "operationCode": "createPlan",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "删除保养计划",
                "path": "/iot/maintenance-domain/plan/delete",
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
                "operationCode": "deletePlan",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "批量删除保养计划",
                "path": "/iot/maintenance-domain/plan/delete-list",
                "method": "DELETE",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "ids",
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
                                "qualifiedName": "kotlin.collections.List"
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
                "operationCode": "deletePlans",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "更新保养计划状态",
                "path": "/iot/maintenance-domain/plan/status",
                "method": "PUT",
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
                        "name": "status",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "状态"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "updatePlanStatus",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "生成到期保养任务",
                "path": "/iot/maintenance-domain/task/generate-due",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int32"
                    },
                    "required": true
                },
                "operationCode": "generateDueTasks",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "标记逾期保养任务",
                "path": "/iot/maintenance-domain/task/mark-overdue",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "integer",
                        "format": "int32"
                    },
                    "required": true
                },
                "operationCode": "markOverdueTasks",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "创建保养任务",
                "path": "/iot/maintenance-domain/task/create",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "task",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "任务"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask"
                        }
                    },
                    "required": true
                },
                "operationCode": "createTask",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "保存保养任务",
                "path": "/iot/maintenance-domain/task/upsert",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "task",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "任务"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask"
                        }
                    },
                    "required": true
                },
                "operationCode": "upsertTask",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "分页查询保养任务",
                "path": "/iot/maintenance-domain/task/page",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "query",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "iotMaintenanceTaskPageInput"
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
                                    "qualifiedName": "site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask"
                                }
                            ],
                            "qualifiedName": "site.addzero.platform.core.PageResult"
                        }
                    },
                    "required": true
                },
                "operationCode": "findTaskPage",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询我的保养历史",
                "path": "/iot/maintenance-domain/task/my-history",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "query",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "iotMaintenanceTaskPageInput"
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
                                    "qualifiedName": "site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask"
                                }
                            ],
                            "qualifiedName": "site.addzero.platform.core.PageResult"
                        }
                    },
                    "required": true
                },
                "operationCode": "findMyHistory",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "开始保养任务",
                "path": "/iot/maintenance-domain/task/start",
                "method": "PUT",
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
                        "name": "version",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "版本号"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "startTask",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "完成保养任务",
                "path": "/iot/maintenance-domain/task/complete",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "iotMaintenanceTaskCompleteInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "completeTask",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T03:10:00",
        "description": "保养计划、任务查询和状态流转。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotMaintenanceApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210081104,
        "name": "巡检任务应用服务",
        "path": "/iot/inspection-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "IotPatrolTaskApplicationService",
        "feature_id": -202608221200023,
        "operations": [
            {
                "name": "统计巡检任务",
                "path": "/iot/inspection-domain/task/statistics",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "projectId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "项目编号"
                    },
                    {
                        "name": "deviceId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "设备编号"
                    },
                    {
                        "name": "createTimeStart",
                        "schema": {
                            "kotlinType": {
                                "nullable": true,
                                "arguments": [
                                ],
                                "qualifiedName": "java.time.LocalDateTime"
                            }
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "创建时间起点"
                    },
                    {
                        "name": "createTimeEnd",
                        "schema": {
                            "kotlinType": {
                                "nullable": true,
                                "arguments": [
                                ],
                                "qualifiedName": "java.time.LocalDateTime"
                            }
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "创建时间终点"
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
                                    "qualifiedName": "kotlin.String"
                                },
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "kotlin.Long"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.Map"
                        }
                    },
                    "required": true
                },
                "operationCode": "statistics",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "开始巡检任务",
                "path": "/iot/inspection-domain/task/start",
                "method": "PUT",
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
                "operationCode": "start",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "完成巡检任务",
                "path": "/iot/inspection-domain/task/complete",
                "method": "PUT",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "task",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "任务"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true
                },
                "operationCode": "complete",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T03:00:00",
        "description": "巡检任务查询和状态流转。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotPatrolTaskApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210081101,
        "name": "巡检计划应用服务",
        "path": "/iot/inspection-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotPatrolPlanApplicationService",
        "feature_id": -202608221200020,
        "operations": [
            {
                "name": "生成巡检任务",
                "path": "/iot/inspection-domain/plan/generate-task",
                "method": "POST",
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
                        "type": "integer",
                        "format": "int64"
                    },
                    "required": true
                },
                "operationCode": "generateTask",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T03:00:00",
        "description": "生成巡检任务。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotPatrolPlanApplication",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210071004,
        "name": "IoT 设备拓扑服务",
        "path": "/iot/device-topology-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotDeviceTopologyService",
        "feature_id": -202608221200017,
        "operations": [
            {
                "name": "查询设备拓扑图",
                "path": "/iot/device-topology-domain/graph",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "deviceId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "设备编号"
                    },
                    {
                        "name": "depth",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "查询深度"
                    },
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
                        "typeRef": {
                            "dtoCode": "iotDeviceTopologyGraphOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "findTopology",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询设备拓扑树",
                "path": "/iot/device-topology-domain/tree",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "rulePlanId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "规则方案编号"
                    },
                    {
                        "name": "categoryType",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分类类型"
                    },
                    {
                        "name": "selectParentMode",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "是否选择父节点"
                    },
                    {
                        "name": "keyword",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关键词"
                    },
                    {
                        "name": "relation",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关系类型"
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
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "findTopologyTree",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "保存拓扑节点",
                "path": "/iot/device-topology-domain/save-node",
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
                                "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作命令"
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
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "saveTopologyNode",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "编辑拓扑节点",
                "path": "/iot/device-topology-domain/edit-node",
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
                                "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作命令"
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
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "editTopologyNode",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "快速创建拓扑",
                "path": "/iot/device-topology-domain/fast",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "fastTopologyInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作命令"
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
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "createFastTopology",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "删除拓扑节点",
                "path": "/iot/device-topology-domain/delete-node",
                "method": "DELETE",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "rulePlanId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "规则方案编号"
                    },
                    {
                        "name": "parentDeviceId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "父设备编号"
                    },
                    {
                        "name": "deviceId",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "设备编号"
                    },
                    {
                        "name": "relation",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "关系类型"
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
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "deleteTopologyNode",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "设备拓扑查询和供电拓扑维护。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotDeviceTopology",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210071003,
        "name": "设备导入完成通知发布器",
        "path": "/iot/device-import-completion-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotDeviceImportCompletionPublisher",
        "feature_id": -202608221200017,
        "operations": [
            {
                "name": "发布设备导入完成通知",
                "path": "/iot/device-import-completion-domain/publish",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "notification",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.iot.device.generated.dto.IotDeviceImportCompletedNotification"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "通知内容"
                    }
                ],
                "operationCode": "publish",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "发布设备导入完成通知。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotDeviceImportCompletionPublisher",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210071002,
        "name": "设备命令日志写入服务",
        "path": "/iot/device-command-log-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "IotDeviceCommandLogWriteService",
        "feature_id": -202608221200016,
        "operations": [
            {
                "name": "保存设备命令日志",
                "path": "/iot/device-command-log-domain/save",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "command",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "iotDeviceCommandLogInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "操作命令"
                    }
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                            ],
                            "qualifiedName": "site.addzero.biz.iot.command.generated.entity.IotDeviceCommandLog"
                        }
                    },
                    "required": true
                },
                "operationCode": "save",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "保存一次设备命令下发日志。",
        "update_time": "2026-08-25T12:12:20",
        "contract_code": "iotDeviceCommandLogWrite",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210071001,
        "name": "IoT 目录查询服务",
        "path": "/iot/catalog-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "class_name": "IotCatalogQueryService",
        "feature_id": -202608221200027,
        "operations": [
            {
                "name": "查询供电拓扑节点类型树",
                "path": "/iot/catalog-domain/topology-types",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.iot.device.generated.dto.DeviceNodeTypeTreeOutput"
                                }
                            ],
                            "qualifiedName": "kotlin.collections.List"
                        }
                    },
                    "required": true
                },
                "operationCode": "findPowerTopologyCategoryTypeTree",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询最近设备地址",
                "path": "/iot/catalog-domain/recent-addresses",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "callContext": true,
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "type": "string"
                        }
                    },
                    "required": true
                },
                "operationCode": "findRecentDeviceAddresses",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T01:10:00",
        "description": "产品、设备分类和地址目录查询。",
        "update_time": "2026-08-26T09:15:00",
        "contract_code": "iotCatalogQuery",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026082017251,
        "name": "IoT 故障告警操作服务",
        "path": "/iot/fault-alarm",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "class_name": "IotFaultAlarmOperationService",
        "feature_id": -202608221200015,
        "operations": [
            {
                "name": "处理故障告警",
                "path": "/iot/fault-alarm/process",
                "method": "POST",
                "transport": "HTTP",
                "parameters": [
                ],
                "callContext": true,
                "description": "记录处理说明和处理人，并把故障告警标记为已处理。",
                "requestBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "id",
                            "processDescription"
                        ],
                        "properties": {
                            "id": {
                                "type": "integer",
                                "format": "int64",
                                "description": "故障告警编号。"
                            },
                            "processor": {
                                "typeRef": {
                                    "dtoCode": "iotFaultAlarmProcessorRef"
                                },
                                "description": "处理人；未填写时使用当前用户。"
                            },
                            "processDescription": {
                                "type": "string",
                                "description": "处理说明。"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json",
                    "description": "填写故障告警编号、处理说明和可选处理人。"
                },
                "responseBody": {
                    "schema": {
                        "type": "boolean"
                    },
                    "required": true,
                    "contentType": "application/json",
                    "description": "是否处理成功。"
                },
                "authenticated": true,
                "operationCode": "process",
                "responseEnvelope": true
            },
            {
                "name": "统计故障告警",
                "path": "/iot/fault-alarm/statistics",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                ],
                "callContext": true,
                "description": "按当前访问租户统计故障告警总数和各处理状态数量。",
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "totalCount",
                            "pendingCount",
                            "processingCount",
                            "processedCount"
                        ],
                        "properties": {
                            "totalCount": {
                                "type": "integer",
                                "format": "int64",
                                "description": "故障告警总数。"
                            },
                            "pendingCount": {
                                "type": "integer",
                                "format": "int64",
                                "description": "未处理数量。"
                            },
                            "processedCount": {
                                "type": "integer",
                                "format": "int64",
                                "description": "已处理数量。"
                            },
                            "processingCount": {
                                "type": "integer",
                                "format": "int64",
                                "description": "处理中数量。"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "statistics",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-20T17:25:15",
        "description": "处理故障告警并按当前访问租户统计处理状态。",
        "update_time": "2026-08-20T17:35:00",
        "contract_code": "iotFaultAlarmOperation",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026081820501,
        "name": "IoT 首页统计服务",
        "path": "/iot/home",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "class_name": "IotHomeStatsService",
        "feature_id": -202608221200032,
        "operations": [
            {
                "name": "查询设备状态数量",
                "path": "/iot/home/statusCount",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                ],
                "callContext": true,
                "description": "返回设备总数以及未激活、完全正常、真离线、心跳丢失、数据异常数量。",
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "iotDeviceStatusCount"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "getDeviceStatusCount",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-18T20:50:00",
        "description": "按当前访问租户统计 IoT 设备工作状态。",
        "update_time": "2026-08-19T00:10:00",
        "contract_code": "iotHomeStats",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);
