CREATE TABLE IF NOT EXISTS "system_oauth2_access_token" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "user_id" BIGINT NOT NULL,
  "user_type" INTEGER NOT NULL,
  "user_info" JSONB,
  "access_token" VARCHAR(255) NOT NULL,
  "refresh_token" VARCHAR(255) NOT NULL,
  "client_id" VARCHAR(255) NOT NULL,
  "scopes" JSONB,
  "expires_time" TIMESTAMP NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_oauth2_approve" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "user_id" BIGINT NOT NULL,
  "user_type" INTEGER NOT NULL,
  "client_id" VARCHAR(255) NOT NULL,
  "scope" VARCHAR(255) NOT NULL,
  "approved" BOOLEAN NOT NULL,
  "expires_time" TIMESTAMP NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_oauth2_client" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "status" INTEGER NOT NULL,
  "client_id" VARCHAR(255) NOT NULL,
  "secret" VARCHAR(255),
  "name" VARCHAR(255) NOT NULL,
  "logo" VARCHAR(255) NOT NULL,
  "description" VARCHAR(255),
  "access_token_validity_seconds" INTEGER NOT NULL,
  "refresh_token_validity_seconds" INTEGER NOT NULL,
  "redirect_uris" JSONB,
  "authorized_grant_types" JSONB,
  "scopes" JSONB,
  "auto_approve_scopes" JSONB,
  "authorities" JSONB,
  "resource_ids" JSONB,
  "additional_information" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_oauth2_code" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "user_id" BIGINT NOT NULL,
  "user_type" INTEGER NOT NULL,
  "code" VARCHAR(255) NOT NULL,
  "client_id" VARCHAR(255) NOT NULL,
  "scopes" JSONB,
  "expires_time" TIMESTAMP NOT NULL,
  "redirect_uri" VARCHAR(255),
  "state" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_oauth2_refresh_token" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "user_id" BIGINT NOT NULL,
  "refresh_token" VARCHAR(255) NOT NULL,
  "user_type" INTEGER NOT NULL,
  "client_id" VARCHAR(255) NOT NULL,
  "scopes" JSONB,
  "expires_time" TIMESTAMP NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_access_token" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "user_id" BIGINT DEFAULT 0;
UPDATE "system_oauth2_access_token" SET "user_id" = 0 WHERE "user_id" IS NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "user_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "user_type" INTEGER DEFAULT 0;
UPDATE "system_oauth2_access_token" SET "user_type" = 0 WHERE "user_type" IS NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "user_type" SET NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "user_type" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "user_info" JSONB;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "access_token" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_access_token" SET "access_token" = '' WHERE "access_token" IS NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "access_token" SET NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "access_token" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "refresh_token" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_access_token" SET "refresh_token" = '' WHERE "refresh_token" IS NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "refresh_token" SET NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "refresh_token" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "client_id" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_access_token" SET "client_id" = '' WHERE "client_id" IS NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "client_id" SET NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "scopes" JSONB;
ALTER TABLE "system_oauth2_access_token" ADD COLUMN IF NOT EXISTS "expires_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_access_token" SET "expires_time" = CURRENT_TIMESTAMP WHERE "expires_time" IS NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "expires_time" SET NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "expires_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "user_info" DROP NOT NULL;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "scopes" DROP NOT NULL;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_approve" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "user_id" BIGINT DEFAULT 0;
UPDATE "system_oauth2_approve" SET "user_id" = 0 WHERE "user_id" IS NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "user_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "user_type" INTEGER DEFAULT 0;
UPDATE "system_oauth2_approve" SET "user_type" = 0 WHERE "user_type" IS NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "user_type" SET NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "user_type" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "client_id" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_approve" SET "client_id" = '' WHERE "client_id" IS NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "client_id" SET NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "scope" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_approve" SET "scope" = '' WHERE "scope" IS NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "scope" SET NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "scope" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "approved" BOOLEAN DEFAULT FALSE;
UPDATE "system_oauth2_approve" SET "approved" = FALSE WHERE "approved" IS NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "approved" SET NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "approved" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve" ADD COLUMN IF NOT EXISTS "expires_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_approve" SET "expires_time" = CURRENT_TIMESTAMP WHERE "expires_time" IS NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "expires_time" SET NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "expires_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_client" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_oauth2_client" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "client_id" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_client" SET "client_id" = '' WHERE "client_id" IS NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "client_id" SET NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "secret" VARCHAR(255);
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_client" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "logo" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_client" SET "logo" = '' WHERE "logo" IS NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "logo" SET NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "logo" DROP DEFAULT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255);
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "access_token_validity_seconds" INTEGER DEFAULT 0;
UPDATE "system_oauth2_client" SET "access_token_validity_seconds" = 0 WHERE "access_token_validity_seconds" IS NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "access_token_validity_seconds" SET NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "access_token_validity_seconds" DROP DEFAULT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "refresh_token_validity_seconds" INTEGER DEFAULT 0;
UPDATE "system_oauth2_client" SET "refresh_token_validity_seconds" = 0 WHERE "refresh_token_validity_seconds" IS NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "refresh_token_validity_seconds" SET NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "refresh_token_validity_seconds" DROP DEFAULT;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "redirect_uris" JSONB;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "authorized_grant_types" JSONB;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "scopes" JSONB;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "auto_approve_scopes" JSONB;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "authorities" JSONB;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "resource_ids" JSONB;
ALTER TABLE "system_oauth2_client" ADD COLUMN IF NOT EXISTS "additional_information" VARCHAR(255);
ALTER TABLE "system_oauth2_client" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "secret" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "redirect_uris" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "authorized_grant_types" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "scopes" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "auto_approve_scopes" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "authorities" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "resource_ids" DROP NOT NULL;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "additional_information" DROP NOT NULL;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_code" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "user_id" BIGINT DEFAULT 0;
UPDATE "system_oauth2_code" SET "user_id" = 0 WHERE "user_id" IS NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "user_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "user_type" INTEGER DEFAULT 0;
UPDATE "system_oauth2_code" SET "user_type" = 0 WHERE "user_type" IS NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "user_type" SET NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "user_type" DROP DEFAULT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_code" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "client_id" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_code" SET "client_id" = '' WHERE "client_id" IS NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "client_id" SET NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "scopes" JSONB;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "expires_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_code" SET "expires_time" = CURRENT_TIMESTAMP WHERE "expires_time" IS NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "expires_time" SET NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "expires_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "redirect_uri" VARCHAR(255);
ALTER TABLE "system_oauth2_code" ADD COLUMN IF NOT EXISTS "state" VARCHAR(255);
ALTER TABLE "system_oauth2_code" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "scopes" DROP NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "redirect_uri" DROP NOT NULL;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "state" DROP NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_refresh_token" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "user_id" BIGINT DEFAULT 0;
UPDATE "system_oauth2_refresh_token" SET "user_id" = 0 WHERE "user_id" IS NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "user_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "refresh_token" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_refresh_token" SET "refresh_token" = '' WHERE "refresh_token" IS NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "refresh_token" SET NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "refresh_token" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "user_type" INTEGER DEFAULT 0;
UPDATE "system_oauth2_refresh_token" SET "user_type" = 0 WHERE "user_type" IS NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "user_type" SET NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "user_type" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "client_id" VARCHAR(255) DEFAULT '';
UPDATE "system_oauth2_refresh_token" SET "client_id" = '' WHERE "client_id" IS NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "client_id" SET NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "scopes" JSONB;
ALTER TABLE "system_oauth2_refresh_token" ADD COLUMN IF NOT EXISTS "expires_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_oauth2_refresh_token" SET "expires_time" = CURRENT_TIMESTAMP WHERE "expires_time" IS NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "expires_time" SET NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "expires_time" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "scopes" DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_oauth2_access_token_access_token" ON "system_oauth2_access_token" ("access_token");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_oauth2_client_client_id" ON "system_oauth2_client" ("client_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_oauth2_code_code" ON "system_oauth2_code" ("code");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_oauth2_refresh_token_refresh_token" ON "system_oauth2_refresh_token" ("refresh_token");
COMMENT ON TABLE "system_oauth2_access_token" IS '
 OAuth2 访问令牌。
';
COMMENT ON COLUMN "system_oauth2_access_token"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_oauth2_access_token"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_oauth2_access_token"."user_info" IS '
 用户冗余信息。
';
COMMENT ON COLUMN "system_oauth2_access_token"."access_token" IS '
 访问令牌。
';
COMMENT ON COLUMN "system_oauth2_access_token"."refresh_token" IS '
 刷新令牌。
';
COMMENT ON COLUMN "system_oauth2_access_token"."client_id" IS '
 客户端编号。
';
COMMENT ON COLUMN "system_oauth2_access_token"."scopes" IS '
 授权范围。
';
COMMENT ON COLUMN "system_oauth2_access_token"."expires_time" IS '
 过期时间。
';
COMMENT ON TABLE "system_oauth2_approve" IS '
 OAuth2 授权批准记录。
';
COMMENT ON COLUMN "system_oauth2_approve"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_oauth2_approve"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_oauth2_approve"."client_id" IS '
 客户端编号。
';
COMMENT ON COLUMN "system_oauth2_approve"."scope" IS '
 授权范围。
';
COMMENT ON COLUMN "system_oauth2_approve"."approved" IS '
 是否批准。
';
COMMENT ON COLUMN "system_oauth2_approve"."expires_time" IS '
 过期时间。
';
COMMENT ON TABLE "system_oauth2_client" IS '
 OAuth2 客户端。
';
COMMENT ON COLUMN "system_oauth2_client"."client_id" IS '
 客户端编号。
';
COMMENT ON COLUMN "system_oauth2_client"."secret" IS '
 客户端密钥。
';
COMMENT ON COLUMN "system_oauth2_client"."name" IS '
 应用名称。
';
COMMENT ON COLUMN "system_oauth2_client"."logo" IS '
 应用图标。
';
COMMENT ON COLUMN "system_oauth2_client"."description" IS '
 应用描述。
';
COMMENT ON COLUMN "system_oauth2_client"."access_token_validity_seconds" IS '
 访问令牌有效期，单位秒。
';
COMMENT ON COLUMN "system_oauth2_client"."refresh_token_validity_seconds" IS '
 刷新令牌有效期，单位秒。
';
COMMENT ON COLUMN "system_oauth2_client"."redirect_uris" IS '
 允许回调地址。
';
COMMENT ON COLUMN "system_oauth2_client"."authorized_grant_types" IS '
 允许授权类型。
';
COMMENT ON COLUMN "system_oauth2_client"."scopes" IS '
 授权范围。
';
COMMENT ON COLUMN "system_oauth2_client"."auto_approve_scopes" IS '
 自动批准范围。
';
COMMENT ON COLUMN "system_oauth2_client"."authorities" IS '
 权限标识。
';
COMMENT ON COLUMN "system_oauth2_client"."resource_ids" IS '
 资源编号。
';
COMMENT ON COLUMN "system_oauth2_client"."additional_information" IS '
 附加信息 JSON。
';
COMMENT ON TABLE "system_oauth2_code" IS '
 OAuth2 授权码。
';
COMMENT ON COLUMN "system_oauth2_code"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_oauth2_code"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_oauth2_code"."code" IS '
 授权码。
';
COMMENT ON COLUMN "system_oauth2_code"."client_id" IS '
 客户端编号。
';
COMMENT ON COLUMN "system_oauth2_code"."scopes" IS '
 授权范围。
';
COMMENT ON COLUMN "system_oauth2_code"."expires_time" IS '
 过期时间。
';
COMMENT ON COLUMN "system_oauth2_code"."redirect_uri" IS '
 回调地址。
';
COMMENT ON COLUMN "system_oauth2_code"."state" IS '
 状态值。
';
COMMENT ON TABLE "system_oauth2_refresh_token" IS '
 OAuth2 刷新令牌。
';
COMMENT ON COLUMN "system_oauth2_refresh_token"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_oauth2_refresh_token"."refresh_token" IS '
 刷新令牌。
';
COMMENT ON COLUMN "system_oauth2_refresh_token"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_oauth2_refresh_token"."client_id" IS '
 客户端编号。
';
COMMENT ON COLUMN "system_oauth2_refresh_token"."scopes" IS '
 授权范围。
';
COMMENT ON COLUMN "system_oauth2_refresh_token"."expires_time" IS '
 过期时间。
';
