DO $$
DECLARE
    table_name text;
    sequence_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'infra_api_access_log',
        'infra_api_error_log',
        'system_login_log',
        'system_operate_log'
    ]
    LOOP
        sequence_name := table_name || '_id_seq';

        EXECUTE format('CREATE SEQUENCE IF NOT EXISTS %I', sequence_name);

        EXECUTE format(
            'SELECT setval(%L, COALESCE((SELECT MAX(id) FROM %I), 0) + 1, false)',
            sequence_name,
            table_name
        );

        EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN id SET DEFAULT nextval(%L)',
            table_name,
            sequence_name
        );

        EXECUTE format('ALTER SEQUENCE %I OWNED BY %I.id', sequence_name, table_name);
    END LOOP;
END $$;
