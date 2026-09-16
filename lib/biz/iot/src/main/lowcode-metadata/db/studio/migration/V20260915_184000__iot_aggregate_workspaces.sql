-- Product and device details own the assembly workflow. Custom panels are host registrations.
UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{detailWorkspace,tabs}',
    '[{"tabCode":"assembly","label":"装配与运行","source":"CUSTOM_PANEL","componentKey":"iot.assembly"}]'::jsonb),
    version=version+1
WHERE model_code IN ('iotDevice','iotProduct');

-- Retain old records for migration audits; these are no longer editable product capabilities.
UPDATE lowcode_relation SET form_visible=false,create_writable=false,update_writable=false
WHERE model_id IN (SELECT id FROM lowcode_model WHERE model_code IN ('iotDevice','iotProduct'))
    AND relation_code IN ('thingModels','protocols');

UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{menu}','{"enabled":false}'::jsonb),version=version+1
WHERE model_code IN ('iotDriverBinding','iotThingBinding','iotProtocol','iotThingModel');
