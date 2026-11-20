-- N10 历史数据迁移：告警配置 -> 通知策略（SQLite 桌面库，与 PG V20261119_140000 对应）。
-- JSONB -> TEXT（json_each / json_object）；TIMESTAMPTZ -> unixepoch 毫秒。
-- 语义与 PG 完全一致：保守迁移，策略默认停用（status=0），ruleCodes 只收可解析的规则编码，
-- 旧 PENDING 通知落点标记 ABANDONED 不自动重投，旧表保留不删。

-- 1） 通知组
INSERT INTO iot_notify_group (tenant_id, name, description, status, created_at, updated_at)
SELECT c.tenant_id,
       '[迁移] ' || c.name,
       '由告警配置 #' || c.id || ' 迁移；启用前请核对成员与渠道',
       0,
       unixepoch('subsec') * 1000,
       unixepoch('subsec') * 1000
FROM iot_alert_config c
WHERE c.deleted = 0
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_group g WHERE g.name = '[迁移] ' || c.name
  );

-- 2） 组成员
INSERT INTO iot_notify_group_member (tenant_id, group_id, member_type, member_id, created_at)
SELECT c.tenant_id, g.id, 'USER', rel.push_recipient_id, unixepoch('subsec') * 1000
FROM iot_alert_config c
JOIN iot_notify_group g ON g.name = '[迁移] ' || c.name
JOIN iot_alert_config_push_recipient rel ON rel.alert_config_id = c.id
WHERE c.deleted = 0
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_group_member m
      WHERE m.group_id = g.id AND m.member_type = 'USER' AND m.member_id = rel.push_recipient_id
  );

-- 3） 策略：groupIds + ruleCodes（只收能解析成规则编码的编号，避免伪造匹配条件）
INSERT INTO iot_notify_policy (tenant_id, name, description, status, match_conditions, created_at, updated_at)
SELECT c.tenant_id,
       '[迁移] ' || c.name,
       '由告警配置 #' || c.id || ' 迁移（默认停用，核对后启用）；原关联规则=' ||
           COALESCE(c.scene_rule_ids, '[]') || '；原级别=' || CAST(c.level AS TEXT),
       0,
       json_object(
           'groupIds', json_array(g.id),
           'ruleCodes', COALESCE(
               (SELECT json_group_array(d.rule_code)
                FROM json_each(c.scene_rule_ids) AS rid(value)
                JOIN iot_rule_definition d ON d.id = CAST(rid.value AS INTEGER) AND d.deleted = 0),
               json_array()
           )
       ),
       unixepoch('subsec') * 1000,
       unixepoch('subsec') * 1000
FROM iot_alert_config c
JOIN iot_notify_group g ON g.name = '[迁移] ' || c.name
WHERE c.deleted = 0
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_policy p WHERE p.name = '[迁移] ' || c.name
  );

-- 4） 级别 -> 渠道组合
INSERT INTO iot_notify_policy_channel (tenant_id, policy_id, level, channel, template_code, created_at)
SELECT p.tenant_id, p.id, c.level, CAST(rt.value AS INTEGER),
       CASE CAST(rt.value AS INTEGER)
           WHEN 1 THEN c.sms_template_code
           WHEN 2 THEN c.mail_template_code
           WHEN 3 THEN c.notify_template_code
           WHEN 4 THEN c.notify_template_code
           ELSE NULL
       END,
       unixepoch('subsec') * 1000
FROM iot_alert_config c
JOIN iot_notify_policy p ON p.name = '[迁移] ' || c.name
CROSS JOIN json_each(c.receive_types) AS rt(value)
WHERE c.deleted = 0
  AND CAST(rt.value AS INTEGER) IN (1, 2, 3, 4)
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_policy_channel pc
      WHERE pc.policy_id = p.id AND pc.channel = CAST(rt.value AS INTEGER)
  );

-- 5） 旧规则通知落点：标记 ABANDONED 并留审计，不自动重投
ALTER TABLE iot_rule_notification ADD COLUMN migration_state TEXT;
ALTER TABLE iot_rule_notification ADD COLUMN migration_note TEXT;
UPDATE iot_rule_notification
SET state = 'ABANDONED',
    migration_state = 'ABANDONED',
    migration_note = 'N10 迁移：旧通知落点无消费端，未自动重投；如需补发请人工核对后经通知策略发起'
WHERE state = 'PENDING'
  AND migration_state IS NULL;
