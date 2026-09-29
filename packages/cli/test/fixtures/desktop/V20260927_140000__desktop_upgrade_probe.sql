-- 仅供隔离应用升级验收；现有业务行应获得默认值且原记录和附件保持不变。
ALTER TABLE infra_config ADD COLUMN desktop_upgrade_marker TEXT NOT NULL DEFAULT 'v2';
