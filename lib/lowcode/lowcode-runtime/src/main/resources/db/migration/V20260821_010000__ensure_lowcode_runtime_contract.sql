CREATE TABLE IF NOT EXISTS lowcode_runtime_contract
(
    contract_key     VARCHAR(255) PRIMARY KEY,
    target_module   VARCHAR(255) NOT NULL,
    route_config    JSONB,
    contract_config JSONB,
    CONSTRAINT chk_lowcode_runtime_contract_payload
        CHECK (num_nonnulls(route_config, contract_config) = 1)
);

CREATE INDEX IF NOT EXISTS idx_lowcode_runtime_contract_target_module
    ON lowcode_runtime_contract (target_module);

COMMENT ON TABLE lowcode_runtime_contract IS '业务应用使用的已编译低代码契约快照';
COMMENT ON COLUMN lowcode_runtime_contract.contract_key IS 'MODEL:modelCode 或 CONTRACT:contractCode';
COMMENT ON COLUMN lowcode_runtime_contract.target_module IS '生成并维护该快照的业务模块';
COMMENT ON COLUMN lowcode_runtime_contract.route_config IS '实体 CRUD 路由 LSI';
COMMENT ON COLUMN lowcode_runtime_contract.contract_config IS '独立业务接口 LSI';
