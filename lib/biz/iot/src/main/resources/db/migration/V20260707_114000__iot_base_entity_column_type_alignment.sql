DO $$
DECLARE
    v_table_name text;
    v_column_name text;
BEGIN
    FOREACH v_table_name IN ARRAY ARRAY[
        'iot_device',
        'iot_device_category',
        'iot_device_relation',
        'iot_product',
        'iot_product_category'
    ]
    LOOP
        IF to_regclass(format('%I.%I', current_schema(), v_table_name)) IS NULL THEN
            CONTINUE;
        END IF;

        FOREACH v_column_name IN ARRAY ARRAY['creator', 'updater']
        LOOP
            IF EXISTS (
                SELECT 1
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = v_table_name
                  AND column_name = v_column_name
                  AND udt_name <> 'int8'
            ) THEN
                EXECUTE format(
                    'ALTER TABLE %I.%I ALTER COLUMN %I DROP DEFAULT',
                    current_schema(),
                    v_table_name,
                    v_column_name
                );
                EXECUTE format(
                    'ALTER TABLE %I.%I ALTER COLUMN %I TYPE BIGINT USING CASE WHEN %I IS NULL OR btrim(%I::text) = '''' THEN NULL WHEN btrim(%I::text) ~ ''^[+-]?[0-9]+$'' THEN btrim(%I::text)::BIGINT ELSE NULL END',
                    current_schema(),
                    v_table_name,
                    v_column_name,
                    v_column_name,
                    v_column_name,
                    v_column_name,
                    v_column_name
                );
            END IF;
        END LOOP;

        IF EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = v_table_name
              AND column_name = 'deleted'
              AND udt_name <> 'int4'
        ) THEN
            EXECUTE format(
                'ALTER TABLE %I.%I ALTER COLUMN %I DROP DEFAULT',
                current_schema(),
                v_table_name,
                'deleted'
            );
            EXECUTE format(
                'ALTER TABLE %I.%I ALTER COLUMN %I TYPE INTEGER USING CASE WHEN %I IS NULL THEN 0 WHEN lower(btrim(%I::text)) IN (''true'', ''t'', ''1'', ''yes'', ''y'') THEN 1 WHEN lower(btrim(%I::text)) IN (''false'', ''f'', ''0'', ''no'', ''n'', '''') THEN 0 WHEN btrim(%I::text) ~ ''^[+-]?[0-9]+$'' THEN btrim(%I::text)::INTEGER ELSE 0 END',
                current_schema(),
                v_table_name,
                'deleted',
                'deleted',
                'deleted',
                'deleted',
                'deleted',
                'deleted'
            );
        END IF;

        IF EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = v_table_name
              AND column_name = 'deleted'
        ) THEN
            EXECUTE format(
                'UPDATE %I.%I SET %I = 0 WHERE %I IS NULL',
                current_schema(),
                v_table_name,
                'deleted',
                'deleted'
            );
            EXECUTE format(
                'ALTER TABLE %I.%I ALTER COLUMN %I SET NOT NULL',
                current_schema(),
                v_table_name,
                'deleted'
            );
        END IF;
    END LOOP;
END $$;
