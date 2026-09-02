SELECT register_library_definition(
    -202608211700011, 'system-mail', '邮件', 1, 1,
    $library$ {"schemaVersion":1,"description":"邮件账户、模板和发送日志。","dependency":"//studio/lib/system/mail","scanPackage":"site.addzero.biz.system.mail","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["EXTERNAL_JWT","LOCAL"],"applicationSelectable":true,"dataScope":{"dictionaryTypePrefixes":["system_mail_"],"menuPathPrefixes":["/system/messages/mail"]},"features":[{"featureCode":"mail","name":"邮件管理","description":"邮件账户、模板和发送日志。","packageName":"site.addzero.biz.system.mail"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:12:40'
);
