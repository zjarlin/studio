-- Imported catalogs are reference/audit data. All new capability writes belong to assemblies.
UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{enabledOperations}',
    '["GET","PAGE","SIMPLE_LIST","LIST_BY_CONDITION"]'::jsonb),version=version+1
WHERE model_code IN ('iotDriverBinding','iotThingBinding','iotProtocol','iotThingModel');
