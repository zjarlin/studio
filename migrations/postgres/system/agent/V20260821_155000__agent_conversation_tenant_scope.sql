ALTER TABLE "platform_agent_conversation"
    ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
