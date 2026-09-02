SELECT register_library_definition(
    -202608211700009, 'system-foundation', '系统基础', 1, 1,
    $library$ {"schemaVersion":1,"description":"字典和平台基础数据。","dependency":"//studio/lib/system/foundation","scanPackage":"site.addzero.biz.system","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["EXTERNAL_JWT","LOCAL"],"applicationSelectable":true,"dataScope":{"dictionaryTypes":["common_status","date_interval","terminal"],"dictionaryTypePrefixes":["infra_boolean_","infra_config_"],"menuPathPrefixes":["/infra/config","/system/dict","/system/post"]},"features":[{"featureCode":"system","name":"系统基础","description":"字典、系统配置和岗位基础数据。","packageName":"site.addzero.biz.system"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:12:10'
);
