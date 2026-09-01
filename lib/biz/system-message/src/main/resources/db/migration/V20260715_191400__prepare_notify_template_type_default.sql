DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'system_notify_template'
          AND column_name = 'type'
    ) THEN
        ALTER TABLE "system_notify_template"
          ALTER COLUMN "type" SET DEFAULT 0;
    END IF;
END $$;
