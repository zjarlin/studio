DO $$
BEGIN
    IF to_regclass('public.lowcode_api_contract') IS NOT NULL THEN
        DELETE FROM lowcode_api_contract
        WHERE target_module = ':lib:biz:offcial'
           OR package_name LIKE 'site.addzero.biz.site.%';
    END IF;
END
$$;
