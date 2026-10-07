-- 管理员在控制面放行的额外可编辑 contributor。
-- 与配置文件里的默认放行集合不同，这里持久化的授权即时生效，无需重启宿主进程。
CREATE TABLE ${studioSchema}.metadata_editor_grant (
    contributor_id TEXT PRIMARY KEY REFERENCES ${studioSchema}.metadata_contributor (id) ON DELETE CASCADE,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    creator BIGINT
);
