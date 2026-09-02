SELECT register_library_definition(
    -202608211700015, 'system-tenant', '租户', 1, 1,
    $library$ {"schemaVersion":1,"description":"租户和租户套餐。","dependency":"//studio/lib/system/tenant","scanPackage":"site.addzero.biz.system.tenant","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["LOCAL"],"applicationSelectable":true,"dataScope":{"menuPathPrefixes":["/system/tenant"]},"features":[{"featureCode":"tenant","name":"租户管理","description":"租户和租户套餐。","packageName":"site.addzero.biz.system.tenant"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:13:20'
);
