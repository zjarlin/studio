CREATE TABLE IF NOT EXISTS cms_industry_information (
    id BIGINT PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    category VARCHAR(64),
    summary VARCHAR(512),
    author VARCHAR(64),
    source_name VARCHAR(128),
    source_url VARCHAR(512),
    published_at TIMESTAMP,
    content_html TEXT,
    featured BOOLEAN NOT NULL DEFAULT FALSE,
    featured_order INT NOT NULL DEFAULT 0,
    status VARCHAR(16) NOT NULL DEFAULT 'PUBLISHED',
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP,
    updater BIGINT,
    creator BIGINT,
    deleted_at TIMESTAMP,
    cover_file_id BIGINT
);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cms_industry_information'
          AND column_name = 'created_at'
    ) AND NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cms_industry_information'
          AND column_name = 'create_time'
    ) THEN
        ALTER TABLE cms_industry_information RENAME COLUMN created_at TO create_time;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cms_industry_information'
          AND column_name = 'updated_at'
    ) AND NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cms_industry_information'
          AND column_name = 'update_time'
    ) THEN
        ALTER TABLE cms_industry_information RENAME COLUMN updated_at TO update_time;
    END IF;
END $$;

ALTER TABLE cms_industry_information
    ADD COLUMN IF NOT EXISTS create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS update_time TIMESTAMP,
    ADD COLUMN IF NOT EXISTS updater BIGINT,
    ADD COLUMN IF NOT EXISTS creator BIGINT;
ALTER TABLE cms_industry_information ALTER COLUMN update_time DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cms_industry_information_publish
    ON cms_industry_information (enabled, status, published_at);
CREATE INDEX IF NOT EXISTS idx_cms_industry_information_featured
    ON cms_industry_information (featured, featured_order, published_at);
CREATE INDEX IF NOT EXISTS idx_cms_industry_information_category
    ON cms_industry_information (category);
CREATE INDEX IF NOT EXISTS idx_cms_industry_information_cover_file
    ON cms_industry_information (cover_file_id);
