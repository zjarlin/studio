UPDATE "platform_agent_definition"
SET "instructions" = REPLACE("instructions", 'editable=true', 'agentEditable=true'),
    "update_time" = CURRENT_TIMESTAMP
WHERE "agent_code" = 'metadataColumnCompletion'
  AND "instructions" LIKE '%每个目标单元格最多生成一个 Patch%'
  AND "instructions" LIKE '% editable=true%';
