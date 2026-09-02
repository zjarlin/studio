SELECT register_library_definition(
    -202608211700012, 'system-message', '消息', 1, 1,
    $library$ {"schemaVersion":1,"description":"站内通知和消息模板。","dependency":"//studio/lib/system/message","scanPackage":"site.addzero.biz.system.message","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["LOCAL"],"applicationSelectable":true,"dataScope":{"dictionaryTypePrefixes":["system_notice_","system_notify_"],"menuPathPrefixes":["/system/messages/notice","/system/messages/notify"]},"features":[{"featureCode":"message","name":"消息通知","description":"通知公告、消息模板和用户消息。","packageName":"site.addzero.biz.system.message"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:12:50'
);
