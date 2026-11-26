ALTER TABLE "platform_agent_conversation"
    ADD COLUMN IF NOT EXISTS "model_id" VARCHAR(255);

COMMENT ON COLUMN "platform_agent_conversation"."model_id" IS '会话当前选择的上游模型标识';
