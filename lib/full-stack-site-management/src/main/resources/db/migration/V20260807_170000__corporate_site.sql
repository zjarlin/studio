CREATE TABLE cms_site_config (
    id BIGINT PRIMARY KEY,
    site_name VARCHAR(128),
    phone VARCHAR(64),
    email VARCHAR(128),
    address VARCHAR(255),
    icp_no VARCHAR(128),
    public_security_no VARCHAR(128),
    wechat_qr_url VARCHAR(512),
    copyright_text VARCHAR(255),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO cms_site_config (id, created_at, updated_at)
VALUES (1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

CREATE TABLE cms_banner (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(128) NOT NULL,
    subtitle VARCHAR(255),
    image_url VARCHAR(512) NOT NULL,
    link_url VARCHAR(512),
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_banner_enabled_sort ON cms_banner (enabled, sort_order);

CREATE TABLE cms_partner (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    logo_url VARCHAR(512) NOT NULL,
    link_url VARCHAR(512),
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_partner_enabled_sort ON cms_partner (enabled, sort_order);

CREATE TABLE cms_product (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    category VARCHAR(64),
    summary VARCHAR(512),
    cover_url VARCHAR(512),
    detail_html TEXT,
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_product_enabled_sort ON cms_product (enabled, sort_order);
CREATE INDEX idx_cms_product_category ON cms_product (category);

CREATE TABLE cms_solution (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    category VARCHAR(64),
    summary VARCHAR(512),
    cover_url VARCHAR(512),
    detail_html TEXT,
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_solution_enabled_sort ON cms_solution (enabled, sort_order);
CREATE INDEX idx_cms_solution_category ON cms_solution (category);

CREATE TABLE cms_news (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    category VARCHAR(64),
    summary VARCHAR(512),
    cover_url VARCHAR(512),
    author VARCHAR(64),
    published_at TIMESTAMP,
    content_html TEXT,
    status VARCHAR(16) NOT NULL DEFAULT 'PUBLISHED',
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_news_enabled_publish ON cms_news (enabled, published_at);
CREATE INDEX idx_cms_news_status_publish ON cms_news (status, published_at);
CREATE INDEX idx_cms_news_category ON cms_news (category);

CREATE TABLE cms_company_profile (
    id BIGINT PRIMARY KEY,
    title VARCHAR(128),
    summary VARCHAR(512),
    content_html TEXT,
    cover_url VARCHAR(512),
    founded_year VARCHAR(32),
    customer_count VARCHAR(32),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO cms_company_profile (id, created_at, updated_at)
VALUES (1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

CREATE TABLE cms_history (
    id BIGSERIAL PRIMARY KEY,
    year_label VARCHAR(32) NOT NULL,
    title VARCHAR(128),
    description VARCHAR(512),
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_history_enabled_sort ON cms_history (enabled, sort_order);

CREATE TABLE cms_certificate (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    image_url VARCHAR(512) NOT NULL,
    description VARCHAR(512),
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_certificate_enabled_sort ON cms_certificate (enabled, sort_order);

CREATE TABLE biz_contact_lead (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    company VARCHAR(128) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    email VARCHAR(128),
    message TEXT,
    source VARCHAR(64) NOT NULL DEFAULT 'contact-page',
    ip VARCHAR(64),
    user_agent VARCHAR(512),
    status VARCHAR(16) NOT NULL DEFAULT 'NEW',
    remark VARCHAR(512),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_biz_contact_lead_created_at ON biz_contact_lead (created_at);
CREATE INDEX idx_biz_contact_lead_status ON biz_contact_lead (status);

CREATE TABLE biz_demo_booking (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    company VARCHAR(128) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    email VARCHAR(128),
    preferred_date DATE,
    preferred_window VARCHAR(32),
    topic VARCHAR(128),
    message TEXT,
    source VARCHAR(64) NOT NULL DEFAULT 'demo-booking',
    ip VARCHAR(64),
    user_agent VARCHAR(512),
    status VARCHAR(16) NOT NULL DEFAULT 'NEW',
    remark VARCHAR(512),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_biz_demo_booking_created_at ON biz_demo_booking (created_at);
CREATE INDEX idx_biz_demo_booking_status ON biz_demo_booking (status);

CREATE TABLE biz_job (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(128) NOT NULL,
    department VARCHAR(128),
    location VARCHAR(128),
    education VARCHAR(64),
    employment_type VARCHAR(64),
    summary VARCHAR(512),
    detail_html TEXT,
    sort_order INT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_biz_job_enabled_sort ON biz_job (enabled, sort_order);

CREATE TABLE biz_job_application (
    id BIGSERIAL PRIMARY KEY,
    job_id BIGINT NOT NULL,
    name VARCHAR(64) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    email VARCHAR(128),
    resume_url VARCHAR(512) NOT NULL,
    resume_object_name VARCHAR(512),
    message VARCHAR(1000),
    ip VARCHAR(64),
    user_agent VARCHAR(512),
    status VARCHAR(16) NOT NULL DEFAULT 'NEW',
    remark VARCHAR(512),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_biz_job_application_job_id ON biz_job_application (job_id);
CREATE INDEX idx_biz_job_application_created_at ON biz_job_application (created_at);

CREATE TABLE cms_attachment (
    id BIGSERIAL PRIMARY KEY,
    biz_type VARCHAR(32) NOT NULL,
    biz_id BIGINT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_url VARCHAR(1024) NOT NULL,
    object_name VARCHAR(512) NOT NULL,
    bucket VARCHAR(128) NOT NULL,
    content_type VARCHAR(128),
    file_size BIGINT NOT NULL DEFAULT 0,
    file_ext VARCHAR(32),
    file_category VARCHAR(32) NOT NULL DEFAULT 'OTHER',
    sort_order INT NOT NULL DEFAULT 0,
    remark VARCHAR(512),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_cms_attachment_biz ON cms_attachment (biz_type, biz_id, sort_order, id);
CREATE INDEX idx_cms_attachment_category ON cms_attachment (file_category);
