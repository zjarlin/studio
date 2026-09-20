DELETE FROM lowcode_query
WHERE model_id IN (SELECT id FROM lowcode_model WHERE model_code IN ('iotDevice','iotProduct'))
AND query_code IN ('rulePlanId','ratedCurrent','topologyLimitCurrent');
UPDATE lowcode_model SET version=version+1 WHERE model_code IN ('iotDevice','iotProduct');
