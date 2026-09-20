UPDATE lowcode_field SET list_visible=false,form_visible=false
WHERE model_id IN (SELECT id FROM lowcode_model WHERE model_code IN ('iotDevice','iotProduct')) AND field_code='rulePlanId';
UPDATE lowcode_model m SET route_config=jsonb_set(route_config,'{queryFields}',
    COALESCE((SELECT jsonb_agg(f) FROM jsonb_array_elements(m.route_config->'queryFields') f
        WHERE f->>'propertyName' NOT IN ('rulePlanId','ratedCurrent','topologyLimitCurrent')), '[]'::jsonb)),version=version+1
WHERE model_code IN ('iotDevice','iotProduct');
