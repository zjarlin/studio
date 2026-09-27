-- 既有持久化列保存枚举名称；显式声明存储类型供离线 DDL 编译使用。
UPDATE lowcode_field SET enum_storage='NAME'
WHERE (id,kotlin_type) IN (
    (-202608211814024,'site.addzero.biz.system.agent.conversation.AgentMessageRole'),
    (-202608211814030,'site.addzero.biz.system.agent.response.AgentResponseStatus'),
    (-202608211814040,'site.addzero.biz.system.agent.tool.AgentFunctionCallHandling'),
    (-202608211814041,'site.addzero.biz.system.agent.tool.StoredAgentToolCallStatus')
);
