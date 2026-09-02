SELECT register_library_definition(
    -202608211700008, 'system-file', '文件管理', 1, 1,
    $library$ {"schemaVersion":1,"description":"文件元数据和内容访问。","dependency":"//studio/lib/system/file","scanPackage":"site.addzero.biz.system.file","kind":"BUILT_IN","runtimeDependencies":["//lib/starter/starter-file-content"],"supportedIdentityModes":["EXTERNAL_JWT","LOCAL"],"applicationSelectable":true,"dataScope":{"dictionaryTypePrefixes":["infra_file_"],"menuPathPrefixes":["/infra/file"]},"features":[{"featureCode":"file","name":"文件管理","description":"文件元数据与内容访问。","packageName":"site.addzero.biz.system.file"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:12:00'
);
