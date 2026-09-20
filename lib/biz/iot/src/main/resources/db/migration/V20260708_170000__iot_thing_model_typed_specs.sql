ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "property_spec" TEXT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "event_spec" TEXT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "service_spec" TEXT;

DO $$
DECLARE
    property_type_expr text := 'NULL';
    property_unit_expr text := 'NULL';
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'property_type'
    ) THEN
        property_type_expr := '"property_type"';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'property_unit'
    ) THEN
        property_unit_expr := '"property_unit"';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'property'
    ) THEN
        EXECUTE format($sql$
            UPDATE "iot_thing_model"
            SET "property_spec" = CASE
                WHEN COALESCE(NULLIF("property", ''), NULLIF(%1$s, ''), NULLIF(%2$s, '')) IS NULL THEN "property_spec"
                WHEN NULLIF("property", '') IS NOT NULL AND left(trim("property"), 1) = '{' THEN
                    jsonb_strip_nulls(
                        "property"::jsonb || jsonb_build_object(
                            'type', NULLIF(%1$s, ''),
                            'unit', NULLIF(%2$s, '')
                        )
                    )::text
                ELSE
                    jsonb_strip_nulls(
                        jsonb_build_object(
                            'description', NULLIF("property", ''),
                            'type', NULLIF(%1$s, ''),
                            'unit', NULLIF(%2$s, '')
                        )
                    )::text
            END
            WHERE "property_spec" IS NULL
        $sql$, property_type_expr, property_unit_expr);
    END IF;
END $$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'event'
    ) THEN
        EXECUTE $sql$
            UPDATE "iot_thing_model"
            SET "event_spec" = CASE
                WHEN NULLIF("event", '') IS NULL THEN "event_spec"
                WHEN left(trim("event"), 1) = '{' THEN "event"
                ELSE jsonb_build_object('description', "event")::text
            END
            WHERE "event_spec" IS NULL
        $sql$;
    END IF;
END $$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'service'
    ) THEN
        EXECUTE $sql$
            UPDATE "iot_thing_model"
            SET "service_spec" = CASE
                WHEN NULLIF("service", '') IS NULL THEN "service_spec"
                WHEN left(trim("service"), 1) = '{' THEN "service"
                ELSE jsonb_build_object('description', "service")::text
            END
            WHERE "service_spec" IS NULL
        $sql$;
    END IF;
END $$;

ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "property";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "property_type";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "property_unit";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "event";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "service";

COMMENT ON COLUMN "iot_thing_model"."property_spec" IS '属性配置。';
COMMENT ON COLUMN "iot_thing_model"."event_spec" IS '事件配置。';
COMMENT ON COLUMN "iot_thing_model"."service_spec" IS '服务配置。';
