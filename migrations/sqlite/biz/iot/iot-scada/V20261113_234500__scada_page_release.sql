-- 页面发布与资产草稿分离；按租户和标识追加不可变版本，回滚也追加新版本。
CREATE TABLE iot_scada_page_release (
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    revision BIGINT NOT NULL,
    name VARCHAR(100) NOT NULL,
    screen_code VARCHAR(80) NOT NULL,
    published_at BIGINT NOT NULL,
    operator_id BIGINT,
    payload TEXT NOT NULL,
    PRIMARY KEY (tenant_id, code, revision)
);
