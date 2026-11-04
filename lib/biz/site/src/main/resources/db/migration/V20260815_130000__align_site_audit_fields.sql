DO $$
DECLARE
    audit_table TEXT;
BEGIN
    FOREACH audit_table IN ARRAY ARRAY[
        'cms_site_config',
        'cms_banner',
        'cms_partner',
        'cms_product',
        'cms_solution',
        'cms_news',
        'cms_company_profile',
        'cms_history',
        'cms_certificate',
        'biz_contact_lead',
        'biz_demo_booking',
        'biz_job'
    ] LOOP
        IF EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = audit_table
              AND column_name = 'created_at'
        ) AND NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = audit_table
              AND column_name = 'create_time'
        ) THEN
            EXECUTE format('ALTER TABLE %I RENAME COLUMN created_at TO create_time', audit_table);
        END IF;

        IF EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = audit_table
              AND column_name = 'updated_at'
        ) AND NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = audit_table
              AND column_name = 'update_time'
        ) THEN
            EXECUTE format('ALTER TABLE %I RENAME COLUMN updated_at TO update_time', audit_table);
        END IF;

        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS updater BIGINT', audit_table);
        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS creator BIGINT', audit_table);
    END LOOP;
END $$;

ALTER INDEX IF EXISTS idx_biz_contact_lead_created_at RENAME TO idx_biz_contact_lead_create_time;
ALTER INDEX IF EXISTS idx_biz_demo_booking_created_at RENAME TO idx_biz_demo_booking_create_time;
