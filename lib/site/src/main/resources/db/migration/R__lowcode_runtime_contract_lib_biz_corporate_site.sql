-- 兼容已经应用旧功能模块名的数据库。
DO $runtime_contract_compatibility$
BEGIN
    IF to_regclass('lowcode_runtime_contract') IS NULL THEN
        RETURN;
    END IF;

    DELETE FROM lowcode_runtime_contract
    WHERE target_module = ':lib:biz:corporate-site';
END
$runtime_contract_compatibility$;
