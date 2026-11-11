-- 推送人的手机号与邮箱改为选填：业务约束是「至少填写一项」，由
-- PushRecipientMutationImpl（后端）与接收人表单的跨字段校验（前端）共同保证。
-- 原先两列都 required，等于强制两项都填，与「只有一个手机号的人也要能收短信告警」冲突。
--
-- 只改这两列；姓名仍是必填。运行时契约（R__lowcode_runtime_contract_*）由
-- packageCodeStudioContributor 重新生成，不要手改。
UPDATE ${studioSchema}.lowcode_field
SET required = FALSE,
    update_time = TIMESTAMP '2026-11-12 09:00:00'
WHERE field_code IN ('email', 'mobile')
  AND model_id = (
      SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotPushRecipient'
  )
  AND required = TRUE;

-- 表单必填项清单同步（该模型 route_config 里目前没有这一项，存在则改，避免以后被回填成必填）。
UPDATE ${studioSchema}.lowcode_model
SET route_config = jsonb_set(route_config, '{formRequiredFields}', '["name"]'::JSONB, TRUE),
    update_time = TIMESTAMP '2026-11-12 09:00:00',
    version = version + 1
WHERE model_code = 'iotPushRecipient'
  AND route_config IS NOT NULL
  AND route_config ? 'formRequiredFields'
  AND route_config -> 'formRequiredFields' <> '["name"]'::JSONB;
