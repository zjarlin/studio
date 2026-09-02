UPDATE ${studioSchema}.lowcode_runtime_contract
SET contract_config = jsonb_set(
    contract_config,
    '{targetModule}',
    to_jsonb(':lib:system:agent'::TEXT)
)
WHERE contributor_id = '${contributorId}'
  AND contract_config ->> 'targetModule' = ':lib:biz:system-agent';
