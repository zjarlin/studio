-- 与 lowcode_field(systemConfig.type).default_value = '2' 保持一致。
-- V1000.926265223.20260728215717 显式 DROP 过该列默认值，这里按元数据重新声明，
-- 兼容旧运行实例、非 Jimmer 写入，并让 AutoDDL 结构比对不再产生默认值差异。
ALTER TABLE "infra_config"
    ALTER COLUMN "type" SET DEFAULT 2;
