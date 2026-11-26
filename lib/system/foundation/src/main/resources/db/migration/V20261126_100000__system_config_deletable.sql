-- 配置中心是否允许删除该键值。
-- 历史系统参数默认不可删除；新建配置由写服务默认允许删除。
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "deletable" BOOLEAN NOT NULL DEFAULT FALSE;
