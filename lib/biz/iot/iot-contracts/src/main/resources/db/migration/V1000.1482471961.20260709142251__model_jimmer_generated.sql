ALTER TABLE "iot_device" ALTER COLUMN "limit_current" DROP DEFAULT;
ALTER TABLE "iot_device"
  ALTER COLUMN "limit_current" TYPE DOUBLE PRECISION
  USING CASE
  WHEN "limit_current" IS NULL OR btrim("limit_current"::text) = '' THEN NULL
  WHEN btrim("limit_current"::text) ~ '^[+-]?([0-9]+(\.[0-9]+)?|\.[0-9]+)$' THEN btrim("limit_current"::text)::DOUBLE PRECISION
  ELSE NULL
END;
ALTER TABLE "iot_device_category" ALTER COLUMN "limit_current" DROP DEFAULT;
ALTER TABLE "iot_device_category"
  ALTER COLUMN "limit_current" TYPE DOUBLE PRECISION
  USING CASE
  WHEN "limit_current" IS NULL OR btrim("limit_current"::text) = '' THEN NULL
  WHEN btrim("limit_current"::text) ~ '^[+-]?([0-9]+(\.[0-9]+)?|\.[0-9]+)$' THEN btrim("limit_current"::text)::DOUBLE PRECISION
  ELSE NULL
END;
