ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "property_spec" TEXT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "event_spec" TEXT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "service_spec" TEXT;

ALTER TABLE "iot_thing_model" ALTER COLUMN "property_spec" TYPE TEXT USING "property_spec"::TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "event_spec" TYPE TEXT USING "event_spec"::TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "service_spec" TYPE TEXT USING "service_spec"::TEXT;

DO $$
DECLARE
    has_property boolean := false;
    has_property_type boolean := false;
    has_property_unit boolean := false;
    property_expr text := 'NULL::text';
    property_type_expr text := 'NULL::text';
    property_unit_expr text := 'NULL::text';
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'property'
    ) INTO has_property;

    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'property_type'
    ) INTO has_property_type;

    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'property_unit'
    ) INTO has_property_unit;

    IF has_property THEN
        property_expr := 'NULLIF("property", '''')';
    END IF;

    IF has_property_type THEN
        property_type_expr := 'NULLIF("property_type", '''')';
    END IF;

    IF has_property_unit THEN
        property_unit_expr := 'NULLIF("property_unit", '''')';
    END IF;

    IF has_property OR has_property_type OR has_property_unit THEN
        EXECUTE format($sql$
            UPDATE "iot_thing_model"
            SET "property_spec" = CASE
                WHEN COALESCE(%1$s, %2$s, %3$s) IS NULL THEN "property_spec"
                WHEN %1$s IS NOT NULL AND left(trim(%1$s), 1) = '{' THEN
                    jsonb_strip_nulls(
                        (%1$s)::jsonb || jsonb_build_object(
                            'type', %2$s,
                            'unit', %3$s
                        )
                    )::text
                ELSE
                    jsonb_strip_nulls(
                        jsonb_build_object(
                            'description', %1$s,
                            'type', %2$s,
                            'unit', %3$s
                        )
                    )::text
            END
            WHERE "property_spec" IS NULL OR "property_spec" = ''
        $sql$, property_expr, property_type_expr, property_unit_expr);
    END IF;
END $$;

DO $$
DECLARE
    has_event boolean := false;
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'event'
    ) INTO has_event;

    IF has_event THEN
        EXECUTE $sql$
            UPDATE "iot_thing_model"
            SET "event_spec" = CASE
                WHEN NULLIF("event", '') IS NULL THEN "event_spec"
                WHEN left(trim("event"), 1) = '{' THEN "event"
                ELSE jsonb_build_object('description', "event")::text
            END
            WHERE "event_spec" IS NULL OR "event_spec" = ''
        $sql$;
    END IF;
END $$;

DO $$
DECLARE
    has_service boolean := false;
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_thing_model'
          AND column_name = 'service'
    ) INTO has_service;

    IF has_service THEN
        EXECUTE $sql$
            UPDATE "iot_thing_model"
            SET "service_spec" = CASE
                WHEN NULLIF("service", '') IS NULL THEN "service_spec"
                WHEN left(trim("service"), 1) = '{' THEN "service"
                ELSE jsonb_build_object('description', "service")::text
            END
            WHERE "service_spec" IS NULL OR "service_spec" = ''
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
