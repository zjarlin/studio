# 短信管理

Maven 坐标：`site.addzero:system-sms`

短信渠道、模板和日志由元数据生成可编辑 Controller；启用渠道列表和模板发送合入对应 Controller，供应商回调由 `SmsCallbackController` 装配。
认证验证码使用 `system_sms_code` 持久化，提供发送频控、过期校验和一次性消费操作，由上层用户认证服务统一控制 JDBC 事务。
