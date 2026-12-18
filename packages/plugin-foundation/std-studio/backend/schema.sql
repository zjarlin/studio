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
