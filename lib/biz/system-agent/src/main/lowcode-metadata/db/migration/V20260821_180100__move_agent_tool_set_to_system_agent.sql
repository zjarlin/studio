-- Agent 工具契约已迁入 system-agent，生成 DTO 必须跟随实现模块。
UPDATE lowcode_dto
SET package_name = 'site.addzero.biz.system.agent.tool',
    target_module = ':lib:biz:system-agent',
    fields = jsonb_set(
        fields,
        '{1,kotlinType,arguments,1,qualifiedName}',
        to_jsonb('site.addzero.biz.system.agent.tool.AgentToolPolicy'::TEXT),
        false
    ),
    update_time = TIMESTAMP '2026-08-21 18:01:00'
WHERE dto_code = 'agentToolSet';
