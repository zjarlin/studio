-- 新建可编辑的邮件工作台；沿用三张独立画面，不更改原菜单与发布权限。
CREATE TEMP TABLE mail_workspace_seed (content TEXT NOT NULL);
INSERT INTO mail_workspace_seed VALUES ('{"id":"mail-workspace","name":"邮件工作台","type":"drawing","items":{},"profile":{"width":960,"height":600},"variables":{},"scadaDrawing":{"version":1,"width":960,"height":600,"connections":[],"shapes":[],"nodes":[{"id":"mail_tabs","symbol":"page-screen-tabs","x":0,"y":0,"scale":1,"rotation":0,"label":"邮件页签","state":"idle","config":{"tabs":[{"label":"邮件账号","screen":"mail-account-page"},{"label":"邮件模板","screen":"mail-template-page"},{"label":"邮件记录","screen":"mail-log-page"}]}}]}}');
INSERT INTO iot_scada_asset (id, tenant_id, code, name, kind, content, revision, create_time, deleted)
SELECT 681541000000000000 + t.id, t.id, 'mail-workspace', '邮件工作台', 'SCREEN', s.content::jsonb, 1, CURRENT_TIMESTAMP, 0
FROM system_tenant t CROSS JOIN mail_workspace_seed s
WHERE NOT EXISTS (SELECT 1 FROM iot_scada_asset a WHERE a.tenant_id=t.id AND a.code='mail-workspace' AND a.kind='SCREEN' AND a.deleted=0);
INSERT INTO iot_scada_asset_change (id, asset_id, tenant_id, code, name, kind, action, revision, operator_id, changed_at, digest, content_bytes, content_snapshot)
SELECT 681542000000000000 + t.id, a.id, t.id, a.code, a.name, 'SCREEN', 'CREATE', 1, NULL, CURRENT_TIMESTAMP, '1edce8f19259a271', 520, s.content
FROM system_tenant t CROSS JOIN mail_workspace_seed s JOIN iot_scada_asset a ON a.id=681541000000000000 + t.id
WHERE a.code='mail-workspace' AND a.kind='SCREEN' AND a.deleted=0 AND a.revision=1 AND a.content=s.content::jsonb
AND NOT EXISTS (SELECT 1 FROM iot_scada_asset_change c WHERE c.asset_id=a.id AND c.revision=1);
DROP TABLE mail_workspace_seed;
