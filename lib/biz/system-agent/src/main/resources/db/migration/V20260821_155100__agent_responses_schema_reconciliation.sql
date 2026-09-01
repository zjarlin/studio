ALTER TABLE "platform_agent_conversation"
    ADD COLUMN IF NOT EXISTS "external_id" VARCHAR(128),
    ADD COLUMN IF NOT EXISTS "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;

UPDATE "platform_agent_conversation"
SET "external_id" = 'conv_' || md5("id"::text || clock_timestamp()::text || random()::text)
WHERE "external_id" IS NULL;

ALTER TABLE "platform_agent_conversation"
    ALTER COLUMN "external_id" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_conversation_external_id"
    ON "platform_agent_conversation" ("external_id");

CREATE TABLE IF NOT EXISTS "platform_agent_conversation_item" (
    "id" BIGINT PRIMARY KEY,
    "item_id" VARCHAR(128) NOT NULL,
    "conversation_id" BIGINT NOT NULL,
    "payload" JSONB NOT NULL,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT,
    CONSTRAINT "fk_platform_agent_conversation_item_conversation"
        FOREIGN KEY ("conversation_id") REFERENCES "platform_agent_conversation" ("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_conversation_item_item_id"
    ON "platform_agent_conversation_item" ("item_id");
CREATE INDEX IF NOT EXISTS "idx_platform_agent_conversation_item_order"
    ON "platform_agent_conversation_item" ("conversation_id", "create_time", "id");

CREATE TABLE IF NOT EXISTS "platform_agent_response" (
    "id" BIGINT PRIMARY KEY,
    "response_id" VARCHAR(128) NOT NULL,
    "conversation_id" BIGINT,
    "status" VARCHAR(32) NOT NULL,
    "background" BOOLEAN NOT NULL DEFAULT FALSE,
    "is_stored" BOOLEAN NOT NULL DEFAULT TRUE,
    "payload" JSONB NOT NULL,
    "tenant_id" BIGINT,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT,
    CONSTRAINT "fk_platform_agent_response_conversation"
        FOREIGN KEY ("conversation_id") REFERENCES "platform_agent_conversation" ("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_response_response_id"
    ON "platform_agent_response" ("response_id");
CREATE INDEX IF NOT EXISTS "idx_platform_agent_response_owner"
    ON "platform_agent_response" ("tenant_id", "creator", "create_time" DESC);

CREATE TABLE IF NOT EXISTS "platform_agent_context_snapshot" (
    "id" BIGINT PRIMARY KEY,
    "snapshot_id" VARCHAR(128) NOT NULL,
    "scene" VARCHAR(128) NOT NULL,
    "payload" JSONB NOT NULL,
    "expires_at" TIMESTAMP NOT NULL,
    "tenant_id" BIGINT,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_context_snapshot_id"
    ON "platform_agent_context_snapshot" ("snapshot_id");
CREATE INDEX IF NOT EXISTS "idx_platform_agent_context_snapshot_owner_expiry"
    ON "platform_agent_context_snapshot" ("tenant_id", "creator", "expires_at" DESC);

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
