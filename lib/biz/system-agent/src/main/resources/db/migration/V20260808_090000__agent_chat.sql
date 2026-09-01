CREATE TABLE IF NOT EXISTS "platform_agent_provider_settings" (
    "id" BIGINT PRIMARY KEY,
    "provider_code" VARCHAR(64) NOT NULL,
    "base_url" VARCHAR(1024) NOT NULL,
    "encrypted_api_key" TEXT NOT NULL,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_provider_settings_code"
    ON "platform_agent_provider_settings" (LOWER("provider_code"));

CREATE TABLE IF NOT EXISTS "platform_agent_conversation" (
    "id" BIGINT PRIMARY KEY,
    "title" VARCHAR(255) NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 1,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT
);

CREATE INDEX IF NOT EXISTS "idx_platform_agent_conversation_updated"
    ON "platform_agent_conversation" ("update_time" DESC, "create_time" DESC);

CREATE TABLE IF NOT EXISTS "platform_agent_message" (
    "id" BIGINT PRIMARY KEY,
    "message_id" VARCHAR(128) NOT NULL,
    "conversation_id" BIGINT NOT NULL,
    "role" VARCHAR(32) NOT NULL,
    "payload" JSONB NOT NULL,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT,
    CONSTRAINT "fk_platform_agent_message_conversation"
        FOREIGN KEY ("conversation_id") REFERENCES "platform_agent_conversation" ("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_message_external_id"
    ON "platform_agent_message" ("message_id");
CREATE INDEX IF NOT EXISTS "idx_platform_agent_message_conversation"
    ON "platform_agent_message" ("conversation_id", "create_time", "id");

COMMENT ON TABLE "platform_agent_provider_settings" IS '智能体模型供应商连接设置';
COMMENT ON COLUMN "platform_agent_provider_settings"."encrypted_api_key" IS '由宿主安全密钥派生的 AES-GCM 密文';
COMMENT ON TABLE "platform_agent_conversation" IS '智能体聊天会话';
COMMENT ON TABLE "platform_agent_message" IS 'AI SDK UIMessage parts 消息记录';
