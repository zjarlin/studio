ALTER TABLE infra_file
    ADD COLUMN IF NOT EXISTS content_sha256 VARCHAR(64);

ALTER TABLE infra_file
    DROP CONSTRAINT IF EXISTS chk_infra_file_content_sha256;

ALTER TABLE infra_file
    ADD CONSTRAINT chk_infra_file_content_sha256
        CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');

CREATE UNIQUE INDEX IF NOT EXISTS uk_infra_file_content_sha256_access
    ON infra_file (content_sha256, public_access)
    WHERE content_sha256 IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uk_infra_file_path
    ON infra_file (path);

COMMENT ON COLUMN infra_file.content_sha256 IS '文件内容的 SHA-256，用于后端幂等上传。';
