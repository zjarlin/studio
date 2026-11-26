ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "access_token" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token"
  ALTER COLUMN "access_token" TYPE TEXT
  USING "access_token"::TEXT;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token"
  ALTER COLUMN "client_id" TYPE TEXT
  USING "client_id"::TEXT;
ALTER TABLE "system_oauth2_access_token" ALTER COLUMN "refresh_token" DROP DEFAULT;
ALTER TABLE "system_oauth2_access_token"
  ALTER COLUMN "refresh_token" TYPE TEXT
  USING "refresh_token"::TEXT;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve"
  ALTER COLUMN "client_id" TYPE TEXT
  USING "client_id"::TEXT;
ALTER TABLE "system_oauth2_approve" ALTER COLUMN "scope" DROP DEFAULT;
ALTER TABLE "system_oauth2_approve"
  ALTER COLUMN "scope" TYPE TEXT
  USING "scope"::TEXT;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "additional_information" DROP DEFAULT;
ALTER TABLE "system_oauth2_client"
  ALTER COLUMN "additional_information" TYPE TEXT
  USING "additional_information"::TEXT;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_client"
  ALTER COLUMN "client_id" TYPE TEXT
  USING "client_id"::TEXT;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "description" DROP DEFAULT;
ALTER TABLE "system_oauth2_client"
  ALTER COLUMN "description" TYPE TEXT
  USING "description"::TEXT;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "logo" DROP DEFAULT;
ALTER TABLE "system_oauth2_client"
  ALTER COLUMN "logo" TYPE TEXT
  USING "logo"::TEXT;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_oauth2_client"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "system_oauth2_client" ALTER COLUMN "secret" DROP DEFAULT;
ALTER TABLE "system_oauth2_client"
  ALTER COLUMN "secret" TYPE TEXT
  USING "secret"::TEXT;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_code"
  ALTER COLUMN "client_id" TYPE TEXT
  USING "client_id"::TEXT;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_oauth2_code"
  ALTER COLUMN "code" TYPE TEXT
  USING "code"::TEXT;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "redirect_uri" DROP DEFAULT;
ALTER TABLE "system_oauth2_code"
  ALTER COLUMN "redirect_uri" TYPE TEXT
  USING "redirect_uri"::TEXT;
ALTER TABLE "system_oauth2_code" ALTER COLUMN "state" DROP DEFAULT;
ALTER TABLE "system_oauth2_code"
  ALTER COLUMN "state" TYPE TEXT
  USING "state"::TEXT;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "client_id" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token"
  ALTER COLUMN "client_id" TYPE TEXT
  USING "client_id"::TEXT;
ALTER TABLE "system_oauth2_refresh_token" ALTER COLUMN "refresh_token" DROP DEFAULT;
ALTER TABLE "system_oauth2_refresh_token"
  ALTER COLUMN "refresh_token" TYPE TEXT
  USING "refresh_token"::TEXT;
