-- 旧注册表仅有 enabled，无法恢复制品，也无法区分停用和卸载。
CREATE TABLE IF NOT EXISTS runtime_plugin_artifact (
    id TEXT NOT NULL,
    version TEXT NOT NULL,
    sha256 TEXT NOT NULL UNIQUE,
    manifest TEXT NOT NULL,
    source TEXT NOT NULL,
    archive BLOB NOT NULL,
    PRIMARY KEY (id, version)
);
CREATE TABLE IF NOT EXISTS runtime_plugin_installation (
    id TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL REFERENCES runtime_plugin_artifact(sha256),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    auto_update INTEGER NOT NULL DEFAULT 1 CHECK (auto_update IN (0, 1))
);
-- 市场级设置（与具体用户无关）：目前只有「每个插件保留的版本数」。
CREATE TABLE IF NOT EXISTS runtime_plugin_market_setting (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_account (
    tenant TEXT NOT NULL,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    account_role TEXT NOT NULL CHECK (account_role IN ('operator','viewer')),
    enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
    revision INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (tenant, username)
);
CREATE TABLE IF NOT EXISTS studio_legacy_identity (
    tenant TEXT NOT NULL, source_tenant TEXT NOT NULL, kind TEXT NOT NULL,
    old_id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(tenant,kind,old_id)
);

CREATE TABLE IF NOT EXISTS studio_agent_page_prompt (
    tenant TEXT NOT NULL,
    page_key TEXT NOT NULL,
    prompt TEXT NOT NULL,
    model_code TEXT NOT NULL DEFAULT '',
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (tenant, page_key)
);

CREATE TABLE IF NOT EXISTS studio_agent_pi_config (
    tenant TEXT NOT NULL PRIMARY KEY,
    base_url TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 运行期资源登记表：definition 是 Avue 原生 option（JSON 文本），由 system-runtime-crud 消费。
CREATE TABLE IF NOT EXISTS runtime_resource (
    code TEXT PRIMARY KEY,
    definition TEXT NOT NULL
);
-- 运行期配置中心表：插件通过 std:db 以幂等方式登记配置项。
CREATE TABLE IF NOT EXISTS infra_config (
    id BIGINT NOT NULL,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater BIGINT,
    creator BIGINT,
    category TEXT NOT NULL,
    config_key TEXT NOT NULL,
    name TEXT NOT NULL,
    remark TEXT,
    type INTEGER NOT NULL DEFAULT 2,
    visible BOOLEAN NOT NULL DEFAULT TRUE,
    value TEXT NOT NULL,
    deletable BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_infra_config_config_key ON infra_config(config_key);
