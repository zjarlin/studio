SELECT register_library_definition(
    -202608211700016, 'system-user', '用户权限', 1, 1,
    $library$ {"schemaVersion":1,"description":"用户、部门、角色和菜单。","dependency":"//studio/lib/system/user","scanPackage":"site.addzero.biz.system.user","kind":"BUILT_IN","runtimeDependencies":[],"supportedIdentityModes":["LOCAL"],"applicationSelectable":true,"dataScope":{"dictionaryTypes":["user_type"],"dictionaryTypePrefixes":["system_data_","system_menu_","system_role_","system_user_"],"menuPathPrefixes":["/system/dept","/system/menu","/system/role","/system/user"]},"features":[{"featureCode":"user","name":"用户权限","description":"用户、部门、角色和菜单。","packageName":"site.addzero.biz.system.user"}]}$library$::JSONB,
    TIMESTAMP '2026-08-21 18:13:30'
);
