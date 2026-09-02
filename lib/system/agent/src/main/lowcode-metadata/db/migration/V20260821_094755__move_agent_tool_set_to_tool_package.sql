UPDATE lowcode_dto
SET package_name = 'site.addzero.platform.agent.tool',
    fields = jsonb_set(
        fields,
        '{1,kotlinType,arguments,1,qualifiedName}',
        to_jsonb('site.addzero.platform.agent.tool.AgentToolPolicy'::TEXT),
        false
    ),
    update_time = TIMESTAMP '2026-08-21 09:47:55'
WHERE dto_code = 'agentToolSet';
