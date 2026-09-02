SELECT register_library_definition(
    -202608211700002, 'system-audit-model', '审计模型', 2, 1,
    $library$ {"schemaVersion":1,"description":"跨领域实体共享的审计和目录模型。","dependency":"//studio/lib/system/audit-model","scanPackage":"site.addzero","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["EXTERNAL_JWT","LOCAL"],"applicationSelectable":false,"dataScope":{},"features":[{"featureCode":"audit-model","name":"审计模型","description":"跨业务实体复用的创建人和更新人关联。","packageName":"site.addzero.platform.persistence.model"},{"featureCode":"area-model","name":"区域共享模型","description":"为避免审计依赖环而集中生成的区域实体。","packageName":"site.addzero.biz.system.area"},{"featureCode":"foundation-model","name":"基础共享模型","description":"为避免审计依赖环而集中生成的基础实体。","packageName":"site.addzero.biz.system"},{"featureCode":"user-model","name":"用户共享模型","description":"审计关联依赖的用户、部门、角色和菜单实体。","packageName":"site.addzero.biz.system.user"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:15:00'
);
