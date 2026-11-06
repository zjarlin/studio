-- 只建立元数据覆盖存储；菜单内容由前端声明同步，不写业务菜单种子。
CREATE TABLE system_menu_metadata (
    id VARCHAR(512) PRIMARY KEY,
    application VARCHAR(128) NOT NULL,
    menu_id BIGINT NOT NULL UNIQUE,
    defaults TEXT NOT NULL,
    overrides TEXT NOT NULL,
    applied TEXT NOT NULL,
    active BOOLEAN NOT NULL
);
