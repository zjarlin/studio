DO $$
DECLARE
    soft_delete_table TEXT;
BEGIN
    FOREACH soft_delete_table IN ARRAY ARRAY[
        'biz_job',
        'cms_banner',
        'cms_certificate',
        'cms_history',
        'cms_industry_information',
        'cms_news',
        'cms_partner',
        'cms_product',
        'cms_solution'
    ] LOOP
        IF EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = soft_delete_table
              AND column_name = 'deleted_at'
        ) AND NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = soft_delete_table
              AND column_name = 'deleted_time'
        ) THEN
            EXECUTE format('ALTER TABLE %I RENAME COLUMN deleted_at TO deleted_time', soft_delete_table);
        END IF;
    END LOOP;
END $$;
