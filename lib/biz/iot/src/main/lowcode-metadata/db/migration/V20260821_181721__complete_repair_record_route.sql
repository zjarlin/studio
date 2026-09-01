UPDATE lowcode_model
SET route_config = $json$
    {
      "path": "/iot-repair-task-record",
      "tree": null,
      "excel": null,
      "className": "IotRepairTaskRecord",
      "modelCode": "iotRepairTaskRecord",
      "aliasPaths": [],
      "dtoSchemas": [],
      "fetchPaths": [],
      "properties": [],
      "description": "IoT repair task record",
      "displayName": null,
      "packageName": "site.addzero.biz.iot.repair",
      "queryFields": [],
      "excludePaths": [],
      "agentExposure": {"operations": {}},
      "authenticated": true,
      "discriminator": null,
      "qualifiedName": "site.addzero.biz.iot.repair.generated.entity.IotRepairTaskRecord",
      "customOperations": [],
      "enabledOperations": ["LIST_BY_CONDITION", "GET", "PAGE", "SIMPLE_LIST"],
      "featurePackageName": "site.addzero.biz.iot.repair",
      "generateController": true
    }
    $json$::JSONB,
    update_time = TIMESTAMP '2026-08-21 18:17:21'
WHERE model_code = 'iotRepairTaskRecord';
