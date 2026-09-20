UPDATE lowcode_dto
SET annotations = '[]'::jsonb,
    update_time = TIMESTAMP '2026-08-21 03:51:00'
WHERE dto_code IN (
    'iotRuleCondition',
    'iotRuleGroup',
    'iotThingServiceSpec',
    'iotThingProtocolSpec',
    'modbusProtocolConfig',
    's7ProtocolConfig'
);
