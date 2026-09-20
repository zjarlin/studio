UPDATE lowcode_model
SET route_config = $json$
    {
      "path": "/iot-repair-task-record",
      "className": "IotRepairTaskRecord",
      "packageName": "site.addzero.biz.iot.repair",
      "qualifiedName": "site.addzero.biz.iot.repair.generated.entity.IotRepairTaskRecord",
      "featurePackageName": "site.addzero.biz.iot.repair",
      "authenticated": true,
      "generateController": true,
      "enabledOperations": ["LIST_BY_CONDITION", "GET", "PAGE", "SIMPLE_LIST"]
    }
    $json$::JSONB,
    update_time = TIMESTAMP '2026-08-21 18:17:20'
WHERE model_code = 'iotRepairTaskRecord';
