ALTER TABLE cms_attachment
    ADD COLUMN file_id BIGINT;

ALTER TABLE cms_attachment
    ALTER COLUMN object_name DROP NOT NULL,
    ALTER COLUMN bucket DROP NOT NULL;

CREATE INDEX idx_cms_attachment_file_id ON cms_attachment (file_id);

ALTER TABLE biz_job_application
    ADD COLUMN resume_file_id BIGINT;

CREATE INDEX idx_biz_job_application_resume_file_id ON biz_job_application (resume_file_id);
