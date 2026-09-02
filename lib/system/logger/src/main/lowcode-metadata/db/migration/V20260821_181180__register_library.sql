SELECT register_library_definition(
    -202608211700010, 'system-logger', '系统日志', 1, 1,
    $library$ {"schemaVersion":1,"description":"访问、操作和登录日志。","dependency":"//studio/lib/system/logger","scanPackage":"site.addzero.biz.system.logger","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["EXTERNAL_JWT","LOCAL"],"applicationSelectable":true,"dataScope":{"dictionaryTypePrefixes":["infra_api_","infra_operate_","system_login_"],"menuPathPrefixes":["/infra/log","/system/log"]},"features":[{"featureCode":"logger","name":"系统日志","description":"访问、错误、登录和操作日志。","packageName":"site.addzero.biz.system.logger"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:12:20'
);
