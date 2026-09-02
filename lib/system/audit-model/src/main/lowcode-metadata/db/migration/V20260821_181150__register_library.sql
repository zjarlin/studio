SELECT register_library_definition(
    -202608211700002, 'system-audit-model', '审计模型', 1, 1,
    $library$ {"schemaVersion":1,"description":"跨领域实体共享的审计模型。","dependency":"//studio/lib/system/audit-model","scanPackage":"site.addzero.platform.persistence.model","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["EXTERNAL_JWT","LOCAL"],"applicationSelectable":false,"dataScope":{},"features":[{"featureCode":"model","name":"用户审计模型","description":"跨业务实体复用的创建人和更新人关联。","packageName":"site.addzero.platform.persistence.model"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:11:50'
);
