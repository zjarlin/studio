UPDATE lowcode_model SET entity_config=jsonb_set(entity_config,'{baseModels}','["BASE_ENTITY","DELETED","TENANT"]'::jsonb),version=version+1 WHERE model_code='iotSimulator';
