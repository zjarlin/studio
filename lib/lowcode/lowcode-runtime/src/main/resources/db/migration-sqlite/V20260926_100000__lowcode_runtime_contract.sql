CREATE TABLE lowcode_runtime_contract (
    contract_key TEXT PRIMARY KEY NOT NULL,
    target_module TEXT NOT NULL,
    route_config TEXT,
    contract_config TEXT,
    CHECK ((route_config IS NOT NULL) + (contract_config IS NOT NULL) = 1),
    CHECK (route_config IS NULL OR json_valid(route_config)),
    CHECK (contract_config IS NULL OR json_valid(contract_config))
);

CREATE INDEX idx_lowcode_runtime_contract_target_module
    ON lowcode_runtime_contract (target_module);
