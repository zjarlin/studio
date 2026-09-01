CREATE TABLE IF NOT EXISTS "platform_agent_definition" (
    "id" BIGINT PRIMARY KEY,
    "agent_code" VARCHAR(128) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "model_code" VARCHAR(255) NOT NULL,
    "instructions" TEXT NOT NULL,
    "tool_codes" JSONB NOT NULL DEFAULT '[]'::JSONB,
    "temperature" DOUBLE PRECISION,
    "max_output_tokens" INTEGER,
    "structured_output" JSONB NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT,
    "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "update_time" TIMESTAMP,
    "creator" BIGINT,
    "updater" BIGINT
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_platform_agent_definition_code"
    ON "platform_agent_definition" (LOWER("agent_code"));
CREATE INDEX IF NOT EXISTS "idx_platform_agent_definition_status"
    ON "platform_agent_definition" ("status");

COMMENT ON TABLE "platform_agent_definition" IS '可跨宿主复用的智能体定义';
COMMENT ON COLUMN "platform_agent_definition"."model_code" IS '由宿主解析的模型配置编码';
COMMENT ON COLUMN "platform_agent_definition"."tool_codes" IS '由宿主解析的工具能力编码';
COMMENT ON COLUMN "platform_agent_definition"."structured_output" IS '严格 JSON Schema 结构化输出契约';
