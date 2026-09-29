UPDATE lowcode_relation SET join_column=NULL,join_table='iot_device_product_link',
    join_table_join_column='device_id',join_table_inverse_column='product_id'
WHERE model_id=(SELECT id FROM lowcode_model WHERE model_code='iotDevice') AND relation_code='product';

UPDATE lowcode_relation SET list_visible=false,form_visible=false,create_writable=false,update_writable=false
WHERE model_id IN (SELECT id FROM lowcode_model WHERE model_code IN ('iotDevice','iotProduct'))
  AND relation_code IN ('protocol','protocols','thingModels');

-- Host-specific historical fields remain stored; the generic IoT editor does not expose them.
UPDATE lowcode_field SET form_visible=false,list_visible=false
WHERE model_id IN (SELECT id FROM lowcode_model WHERE model_code IN ('iotDevice','iotProduct'))
  AND field_code IN ('namespace','topologyParentId','topologyLimitCurrent','ratedCurrent','protocolConfig');
UPDATE lowcode_model SET version=version+1 WHERE model_code IN ('iotDevice','iotProduct');
