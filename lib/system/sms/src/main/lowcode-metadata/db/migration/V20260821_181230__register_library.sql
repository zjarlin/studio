SELECT register_library_definition(
    -202608211700014, 'system-sms', '短信', 1, 1,
    $library$ {"schemaVersion":1,"description":"短信渠道、模板和发送日志。","dependency":"//studio/lib/system/sms","scanPackage":"site.addzero.biz.system.sms","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["EXTERNAL_JWT","LOCAL"],"applicationSelectable":true,"dataScope":{"dictionaryTypePrefixes":["system_sms_"],"menuPathPrefixes":["/system/messages/sms"]},"features":[{"featureCode":"sms","name":"短信管理","description":"短信渠道、模板和发送日志。","packageName":"site.addzero.biz.system.sms"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:13:10'
);
