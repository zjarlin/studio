UPDATE lowcode_model
SET entity_config = ' {
      "sourceMode":"GENERATED",
      "baseMode":"INHERITED",
      "baseModels":["SNOWFLAKE_ID","CREATE_TIME","UPDATE_TIME"],
      "superTypes":[],
      "inheritedProperties":[]
    }'::JSONB,
    update_time = TIMESTAMP '2026-09-06 10:10:00',
    version = version + 1
WHERE model_code = 'iotDeviceData';
