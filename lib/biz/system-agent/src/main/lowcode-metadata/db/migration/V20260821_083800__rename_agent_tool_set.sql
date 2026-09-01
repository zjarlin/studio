UPDATE lowcode_dto
SET dto_code = 'agentToolSet',
    name = 'Agent 工具集合',
    class_name = 'AgentToolSet',
    description = '由 DTO 编译器生成的工具注册表与策略集合。',
    update_time = TIMESTAMP '2026-08-21 08:38:00'
WHERE dto_code = 'koogToolSet';
