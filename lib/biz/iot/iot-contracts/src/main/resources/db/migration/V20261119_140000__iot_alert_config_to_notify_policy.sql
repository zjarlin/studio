-- N10 历史数据迁移：告警配置 -> 通知策略（PostgreSQL）。
--
-- 语义约定（重要）：
--   * 旧 iot_alert_config 是"级别 + 接收方式 + 模板 + 接收人 + 关联规则"的单条配置；
--     三层模型里这些字段分别落到 iot_notify_policy / iot_notify_policy_channel /
--     iot_notify_group / iot_notify_group_member。
--   * 关联规则（scene_rule_ids）优先解析为 iot_rule_definition.rule_code 写入
--     match_conditions.ruleCodes；无法解析的历史编号只写入 description 留痕，
--     不伪造匹配条件（否则策略要么永不命中、要么对所有告警误发）。
--   * 迁移出来的策略 status=0（停用）：历史规则与告警事件的对应关系需在 182 人工核对后
--     再启用，避免上线即向真实用户群发。这是一次"保守迁移"，不是自动启用。
--   * 全部 INSERT 以 "[迁移] <配置名>" 为自然键做幂等；旧表保留不删。

-- 1） 每个旧配置建一个通知组（接收人容器）
INSERT INTO iot_notify_group (tenant_id, name, description, status, created_at, updated_at)
SELECT c.tenant_id,
       '[迁移] ' || c.name,
       '由告警配置 #' || c.id || ' 迁移；启用前请核对成员与渠道',
       0,
       now(), now()
FROM iot_alert_config c
WHERE c.deleted = 0
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_group g WHERE g.name = '[迁移] ' || c.name
  );

-- 2） 组成员：旧推送人即 system_users.id（见 V20260903_154000），按 USER 成员迁入
INSERT INTO iot_notify_group_member (tenant_id, group_id, member_type, member_id, created_at)
SELECT c.tenant_id, g.id, 'USER', rel.push_recipient_id, now()
FROM iot_alert_config c
JOIN iot_notify_group g ON g.name = '[迁移] ' || c.name
JOIN iot_alert_config_push_recipient rel ON rel.alert_config_id = c.id
WHERE c.deleted = 0
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_group_member m
      WHERE m.group_id = g.id AND m.member_type = 'USER' AND m.member_id = rel.push_recipient_id
  );

-- 3） 策略：groupIds 指向上面建的组；ruleCodes 只收能解析成规则编码的编号
INSERT INTO iot_notify_policy (tenant_id, name, description, status, match_conditions, created_at, updated_at)
SELECT c.tenant_id,
       '[迁移] ' || c.name,
       '由告警配置 #' || c.id || ' 迁移（默认停用，核对后启用）；原关联规则=' ||
           COALESCE(c.scene_rule_ids::text, '[]') ||
           '；原级别=' || c.level::text,
       0,
       (SELECT jsonb_build_object(
            'groupIds', jsonb_build_array(g.id),
            'ruleCodes', COALESCE(
                (SELECT jsonb_agg(d.rule_code ORDER BY d.rule_code)
                 FROM jsonb_array_elements_text(c.scene_rule_ids) AS rid(value)
                 JOIN iot_rule_definition d
                   ON d.id = CASE WHEN rid.value ~ '^[0-9]+$' THEN rid.value::bigint END
                  AND d.deleted = 0),
                '[]'::jsonb
            )
        )),
       now(), now()
FROM iot_alert_config c
JOIN iot_notify_group g ON g.name = '[迁移] ' || c.name
WHERE c.deleted = 0
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_policy p WHERE p.name = '[迁移] ' || c.name
  );

-- 4） 级别 -> 渠道组合：按旧 receive_types 展开，模板编码按渠道映射
INSERT INTO iot_notify_policy_channel (tenant_id, policy_id, level, channel, template_code, created_at)
SELECT p.tenant_id, p.id, c.level, (rt.value)::int,
       CASE (rt.value)::int
           WHEN 1 THEN c.sms_template_code
           WHEN 2 THEN c.mail_template_code
           WHEN 3 THEN c.notify_template_code
           WHEN 4 THEN c.notify_template_code
           ELSE NULL
       END,
       now()
FROM iot_alert_config c
JOIN iot_notify_policy p ON p.name = '[迁移] ' || c.name
CROSS JOIN LATERAL jsonb_array_elements_text(c.receive_types) AS rt(value)
WHERE c.deleted = 0
  AND (rt.value)::int IN (1, 2, 3, 4)
  AND NOT EXISTS (
      SELECT 1 FROM iot_notify_policy_channel pc
      WHERE pc.policy_id = p.id AND pc.channel = (rt.value)::int
  );

-- 5） 旧规则通知落点：无消费端（N0 起不再写入），存量 PENDING 标记 ABANDONED 并留审计。
--    不自动重投旧消息：内容可能已过期、收件人可能已变更，重投需人工决策。
ALTER TABLE iot_rule_notification ADD COLUMN IF NOT EXISTS migration_state TEXT;
ALTER TABLE iot_rule_notification ADD COLUMN IF NOT EXISTS migration_note TEXT;
UPDATE iot_rule_notification
SET state = 'ABANDONED',
    migration_state = 'ABANDONED',
    migration_note = 'N10 迁移：旧通知落点无消费端，未自动重投；如需补发请人工核对后经通知策略发起'
WHERE state = 'PENDING'
  AND migration_state IS NULL;

COMMENT ON TABLE iot_alert_config IS '【已废弃】告警接收配置；收件人/渠道/模板已由 iot_notify_policy 承载，仅保留只读兼容';
COMMENT ON TABLE iot_rule_notification IS '【已废弃】规则通知落点；投递统一由 iot_notify_delivery 承载';
