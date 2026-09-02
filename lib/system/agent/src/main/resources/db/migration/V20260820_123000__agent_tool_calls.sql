CREATE TABLE IF NOT EXISTS "platform_agent_tool_call" (
    "id" BIGINT PRIMARY KEY,
    "call_id" VARCHAR(128) NOT NULL,
    "response_id" VARCHAR(128) NOT NULL,
    "conversation_id" BIGINT,
    "function_item_id" VARCHAR(128) NOT NULL,
    "provider_call_id" VARCHAR(255) NOT NULL,
    "tool_name" VARCHAR(64) NOT NULL,
    "arguments_json" TEXT NOT NULL,
    "handling" VARCHAR(32) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "context_snapshot_id" VARCHAR(128),
    "output" TEXT,
    "expires_at" TIMESTAMP NOT NULL,
    "tenant_id" BIGINT,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT,
    CONSTRAINT "fk_platform_agent_tool_call_conversation"
        FOREIGN KEY ("conversation_id") REFERENCES "platform_agent_conversation" ("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_tool_call_call_id"
    ON "platform_agent_tool_call" ("call_id");
CREATE INDEX IF NOT EXISTS "idx_platform_agent_tool_call_owner_status"
    ON "platform_agent_tool_call" ("tenant_id", "creator", "status", "expires_at");
CREATE INDEX IF NOT EXISTS "idx_platform_agent_tool_call_response"
    ON "platform_agent_tool_call" ("response_id");

COMMENT ON TABLE "platform_agent_tool_call" IS '等待客户端结果或写入确认的 Responses function call';
