-- 自定义 Provider 仅负责查询和派生值，Excel 表头及列顺序由低代码元数据统一维护。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        COALESCE(model.route_config, '{}'::JSONB),
        '{excel,exportColumns}',
        export_metadata.columns,
        true
    ),
    update_time = TIMESTAMP '2026-08-20 14:00:00'
FROM (
    VALUES
        (
            'iotFaultAlarm',
            $json$[
              {"name":"id","type":"integer","format":"int64","required":true,"arrayItemType":null,"description":"告警编号。","dictionaryCode":null},
              {"name":"deviceCode","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备编码。","dictionaryCode":null},
              {"name":"deviceName","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备名称。","dictionaryCode":null},
              {"name":"categoryNames","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备分类。","dictionaryCode":null},
              {"name":"alarmLevel","type":"string","format":null,"required":false,"arrayItemType":null,"description":"告警等级。","dictionaryCode":null},
              {"name":"alarmContent","type":"string","format":null,"required":false,"arrayItemType":null,"description":"告警信息描述。","dictionaryCode":null},
              {"name":"installLocation","type":"string","format":null,"required":false,"arrayItemType":null,"description":"安装位置。","dictionaryCode":null},
              {"name":"processorName","type":"string","format":null,"required":false,"arrayItemType":null,"description":"负责人。","dictionaryCode":null},
              {"name":"processorMobile","type":"string","format":null,"required":false,"arrayItemType":null,"description":"负责人联系方式。","dictionaryCode":null},
              {"name":"alarmTime","type":"string","format":"date-time","required":false,"arrayItemType":null,"description":"告警上报时间。","dictionaryCode":null},
              {"name":"processStatus","type":"string","format":null,"required":false,"arrayItemType":null,"description":"故障处理状态。","dictionaryCode":null}
            ]$json$::JSONB
        ),
        (
            'iotDevice',
            $json$[
              {"name":"deviceKey","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备编码。","dictionaryCode":null},
              {"name":"name","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备名称。","dictionaryCode":null},
              {"name":"categoryNames","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备分类。","dictionaryCode":null},
              {"name":"address","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备地址。","dictionaryCode":null},
              {"name":"status","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备启用状态。","dictionaryCode":null},
              {"name":"keepaliveTime","type":"integer","format":"int32","required":false,"arrayItemType":null,"description":"心跳保活时间。","dictionaryCode":null},
              {"name":"productName","type":"string","format":null,"required":false,"arrayItemType":null,"description":"所属产品。","dictionaryCode":null},
              {"name":"productModel","type":"string","format":null,"required":false,"arrayItemType":null,"description":"产品型号。","dictionaryCode":null}
            ]$json$::JSONB
        ),
        (
            'powerFaultPrediction',
            $json$[
              {"name":"predictionCode","type":"string","format":null,"required":false,"arrayItemType":null,"description":"预警编号。","dictionaryCode":null},
              {"name":"deviceId","type":"integer","format":"int64","required":false,"arrayItemType":null,"description":"设备ID。","dictionaryCode":null},
              {"name":"deviceKey","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备编号。","dictionaryCode":null},
              {"name":"deviceName","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备名称。","dictionaryCode":null},
              {"name":"categoryNames","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备类型。","dictionaryCode":null},
              {"name":"predictionLevel","type":"string","format":null,"required":false,"arrayItemType":null,"description":"预警等级。","dictionaryCode":null},
              {"name":"predictionContent","type":"string","format":null,"required":false,"arrayItemType":null,"description":"预警信息描述。","dictionaryCode":null},
              {"name":"installLocation","type":"string","format":null,"required":false,"arrayItemType":null,"description":"安装位置。","dictionaryCode":null},
              {"name":"processorName","type":"string","format":null,"required":false,"arrayItemType":null,"description":"负责人。","dictionaryCode":null},
              {"name":"processorMobile","type":"string","format":null,"required":false,"arrayItemType":null,"description":"负责人联系方式。","dictionaryCode":null},
              {"name":"predictionTime","type":"string","format":"date-time","required":false,"arrayItemType":null,"description":"预警时间。","dictionaryCode":null},
              {"name":"processStatus","type":"string","format":null,"required":false,"arrayItemType":null,"description":"处理状态。","dictionaryCode":null}
            ]$json$::JSONB
        ),
        (
            'iotRepairTask',
            $json$[
              {"name":"orderNo","type":"string","format":null,"required":false,"arrayItemType":null,"description":"工单号。","dictionaryCode":null},
              {"name":"deviceName","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备名称。","dictionaryCode":null},
              {"name":"deviceKey","type":"string","format":null,"required":false,"arrayItemType":null,"description":"设备编号。","dictionaryCode":null},
              {"name":"faultLocation","type":"string","format":null,"required":false,"arrayItemType":null,"description":"故障位置。","dictionaryCode":null},
              {"name":"urgentStatus","type":"string","format":null,"required":false,"arrayItemType":null,"description":"紧急状态。","dictionaryCode":null},
              {"name":"taskStatus","type":"string","format":null,"required":false,"arrayItemType":null,"description":"任务状态。","dictionaryCode":null},
              {"name":"reporterWorkNo","type":"string","format":null,"required":false,"arrayItemType":null,"description":"报修人员。","dictionaryCode":null},
              {"name":"reporterMobile","type":"string","format":null,"required":false,"arrayItemType":null,"description":"保修人员联系方式。","dictionaryCode":null},
              {"name":"createTime","type":"string","format":"date-time","required":false,"arrayItemType":null,"description":"任务创建时间。","dictionaryCode":null}
            ]$json$::JSONB
        )
) AS export_metadata(model_code, columns)
WHERE model.model_code = export_metadata.model_code;
