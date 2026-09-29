ALTER TABLE cms_banner ADD COLUMN image_file_id BIGINT;
ALTER TABLE cms_partner ADD COLUMN logo_file_id BIGINT;
ALTER TABLE cms_company_profile ADD COLUMN cover_file_id BIGINT;
ALTER TABLE cms_certificate ADD COLUMN image_file_id BIGINT;
ALTER TABLE cms_news ADD COLUMN cover_file_id BIGINT;
ALTER TABLE cms_product ADD COLUMN cover_file_id BIGINT;
ALTER TABLE cms_solution ADD COLUMN cover_file_id BIGINT;
ALTER TABLE cms_site_config ADD COLUMN wechat_qr_file_id BIGINT;

DO $$
BEGIN
    IF to_regclass('public.infra_file') IS NOT NULL THEN
        UPDATE cms_banner record SET image_file_id = file.id
        FROM infra_file file WHERE record.image_url = file.url;
        UPDATE cms_partner record SET logo_file_id = file.id
        FROM infra_file file WHERE record.logo_url = file.url;
        UPDATE cms_company_profile record SET cover_file_id = file.id
        FROM infra_file file WHERE record.cover_url = file.url;
        UPDATE cms_certificate record SET image_file_id = file.id
        FROM infra_file file WHERE record.image_url = file.url;
        UPDATE cms_news record SET cover_file_id = file.id
        FROM infra_file file WHERE record.cover_url = file.url;
        UPDATE cms_product record SET cover_file_id = file.id
        FROM infra_file file WHERE record.cover_url = file.url;
        UPDATE cms_solution record SET cover_file_id = file.id
        FROM infra_file file WHERE record.cover_url = file.url;
        UPDATE cms_site_config record SET wechat_qr_file_id = file.id
        FROM infra_file file WHERE record.wechat_qr_url = file.url;
    END IF;
END $$;

ALTER TABLE cms_banner DROP COLUMN image_url;
ALTER TABLE cms_partner DROP COLUMN logo_url;
ALTER TABLE cms_company_profile DROP COLUMN cover_url;
ALTER TABLE cms_certificate DROP COLUMN image_url;
ALTER TABLE cms_news DROP COLUMN cover_url;
ALTER TABLE cms_product DROP COLUMN cover_url;
ALTER TABLE cms_solution DROP COLUMN cover_url;
ALTER TABLE cms_site_config DROP COLUMN wechat_qr_url;

CREATE INDEX idx_cms_banner_image_file ON cms_banner (image_file_id);
CREATE INDEX idx_cms_partner_logo_file ON cms_partner (logo_file_id);
CREATE INDEX idx_cms_company_profile_cover_file ON cms_company_profile (cover_file_id);
CREATE INDEX idx_cms_certificate_image_file ON cms_certificate (image_file_id);
CREATE INDEX idx_cms_news_cover_file ON cms_news (cover_file_id);
CREATE INDEX idx_cms_product_cover_file ON cms_product (cover_file_id);
CREATE INDEX idx_cms_solution_cover_file ON cms_solution (cover_file_id);
CREATE INDEX idx_cms_site_config_wechat_qr_file ON cms_site_config (wechat_qr_file_id);

DROP TABLE IF EXISTS cms_attachment;
DROP TABLE IF EXISTS biz_job_application;
