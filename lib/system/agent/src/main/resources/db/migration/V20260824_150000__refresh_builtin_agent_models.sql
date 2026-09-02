UPDATE "platform_agent_definition"
SET "model_code" = 'gpt-5.4-mini',
    "update_time" = CURRENT_TIMESTAMP
WHERE "agent_code" IN (
    'constantItemCompletion',
    'metadataColumnCompletion'
)
  AND "model_code" = 'gpt-5-mini';
