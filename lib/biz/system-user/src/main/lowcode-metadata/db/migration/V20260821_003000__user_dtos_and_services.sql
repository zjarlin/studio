WITH dto_data(id, dto_code, name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (-202608210030001, 'rolePageQuery', '角色分页查询', 'RolePageQuery', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"name","nullability":"NULLABLE","schema":{"type":"string","description":"角色名称。"}},
         {"name":"code","nullability":"NULLABLE","schema":{"type":"string","description":"角色编码。"}},
         {"name":"status","nullability":"NULLABLE","schema":{"type":"integer","format":"int32","description":"角色状态。"}},
         {"name":"createTimeStart","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"创建时间起点。"}},
         {"name":"createTimeEnd","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"创建时间终点。"}},
         {"name":"pageNo","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"页码。"}},
         {"name":"pageSize","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"每页数量。"}}
       ]$json$::jsonb, '角色分页查询条件。'),
      (-202608210030002, 'menuQuery', '菜单查询', 'MenuQuery', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"name","nullability":"NULLABLE","schema":{"type":"string","description":"菜单名称。"}},
         {"name":"status","nullability":"NULLABLE","schema":{"type":"integer","format":"int32","description":"菜单状态。"}}
       ]$json$::jsonb, '菜单查询条件。'),
      (-202608210030003, 'menuMoveInput', '菜单移动输入', 'MenuMoveCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"sourceId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"源菜单编号。"}},
         {"name":"targetId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"目标菜单编号。"}},
         {"name":"dropType","nullability":"NON_NULL","schema":{"type":"string","description":"放置方式。"}}
       ]$json$::jsonb, '菜单树拖拽移动输入。'),
      (-202608210030004, 'menuChangeParentInput', '菜单修改父级输入', 'MenuChangeParentCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"nodeId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"菜单编号。"}},
         {"name":"parentId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"父菜单编号。"}}
       ]$json$::jsonb, '菜单修改父级输入。'),
      (-202608210030005, 'roleMenuAssignInput', '角色菜单分配输入', 'RoleMenuAssignCommand', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"roleId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"menuIds","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false},"defaultValue":{"kind":"EMPTY_SET"}}
       ]$json$::jsonb, '角色菜单分配输入。'),
      (-202608210030006, 'roleDataScopeAssignInput', '角色数据范围分配输入', 'RoleDataScopeAssignCommand', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"roleId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"dataScope","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true}},
         {"name":"dataScopeDeptIds","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false},"defaultValue":{"kind":"EMPTY_SET"}}
       ]$json$::jsonb, '角色数据范围分配输入。'),
      (-202608210030007, 'userRoleAssignInput', '用户角色分配输入', 'UserRoleAssignCommand', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"userId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"roleIds","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false},"defaultValue":{"kind":"EMPTY_SET"}}
       ]$json$::jsonb, '用户角色分配输入。'),
      (-202608210030008, 'systemLoginIdentity', '系统登录身份', 'SystemLoginIdentity', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"userId","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"userType","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"tenantId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"permissions","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"roles","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}}
       ]$json$::jsonb, '数据库用户登录后的身份。'),
      (-202608210030009, 'systemPermissionSnapshot', '系统权限快照', 'SystemPermissionSnapshot', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"user","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.system.user.generated.entity.SystemUser","arguments":[],"nullable":false}},
         {"name":"roles","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"permissions","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"menus","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.system.user.generated.entity.SystemMenu","arguments":[],"nullable":false}],"nullable":false}}
       ]$json$::jsonb, '当前数据库用户的权限快照。'),
      (-202608210030010, 'systemUserExcelCatalog', '用户 Excel 目录', 'SystemUserExcelCatalog', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"departmentIdsByName","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}],"nullable":false}},
         {"name":"roleIdsByName","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}],"nullable":false}},
         {"name":"dictionaries","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.platform.lowcode.excel.CrudExcelDictionaryOption","arguments":[],"nullable":false}],"nullable":false}],"nullable":false}}
       ]$json$::jsonb, '用户 Excel 导入使用的部门、角色和字典目录。'),
      (-202608210030011, 'userImportCompletedNotification', '用户导入完成通知', 'UserImportCompletedNotification', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"operatorUserId","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"tenantId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"importedUserCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"updateSupport","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Boolean","arguments":[],"nullable":false}}
       ]$json$::jsonb, '用户 Excel 导入成功后发送给当前操作人的通知。'),
      (-202608210030012, 'userPasswordInput', '用户密码输入', 'UserPasswordCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"用户编号。"}},
         {"name":"password","nullability":"NULLABLE","schema":{"type":"string","description":"新密码。"}}
       ]$json$::jsonb, '管理员修改用户密码输入。'),
      (-202608210030013, 'userStatusInput', '用户状态输入', 'UserStatusCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"用户编号。"}},
         {"name":"status","nullability":"NULLABLE","schema":{"type":"integer","format":"int32","description":"用户状态。"}}
       ]$json$::jsonb, '管理员修改用户状态输入。'),
      (-202608210030014, 'userProfileUpdateInput', '用户资料更新输入', 'UserProfileUpdateCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"nickname","nullability":"NULLABLE","schema":{"type":"string","description":"用户昵称。"}},
         {"name":"email","nullability":"NULLABLE","schema":{"type":"string","description":"邮箱。"}},
         {"name":"mobile","nullability":"NULLABLE","schema":{"type":"string","description":"手机号。"}},
         {"name":"sex","nullability":"NULLABLE","schema":{"type":"string","description":"性别。"}},
         {"name":"avatar","nullability":"NULLABLE","schema":{"type":"string","description":"头像地址。"}}
       ]$json$::jsonb, '当前用户资料更新输入。'),
      (-202608210030015, 'userProfilePasswordInput', '用户资料密码更新输入', 'UserProfileUpdatePasswordCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"oldPassword","nullability":"NULLABLE","schema":{"type":"string","description":"原密码。"}},
         {"name":"newPassword","nullability":"NULLABLE","schema":{"type":"string","description":"新密码。"}}
       ]$json$::jsonb, '当前用户修改密码输入。'),
      (-202608210030016, 'userPageQuery', '用户分页查询', 'UserPageQuery', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"username","nullability":"NULLABLE","schema":{"type":"string","description":"用户账号。"}},
         {"name":"mobile","nullability":"NULLABLE","schema":{"type":"string","description":"手机号。"}},
         {"name":"status","nullability":"NULLABLE","schema":{"type":"integer","format":"int32","description":"用户状态。"}},
         {"name":"createTimeStart","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"创建时间起点。"}},
         {"name":"createTimeEnd","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"创建时间终点。"}},
         {"name":"deptId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"部门编号。"}},
         {"name":"roleId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"角色编号。"}},
         {"name":"pageNo","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"页码。"}},
         {"name":"pageSize","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"每页数量。"}}
       ]$json$::jsonb, '用户分页查询条件。'),
      (-202608210030017, 'departmentMoveInput', '部门移动输入', 'DepartmentMoveCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"sourceId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"源部门编号。"}},
         {"name":"targetId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"目标部门编号。"}},
         {"name":"dropType","nullability":"NON_NULL","schema":{"type":"string","description":"放置方式。"}}
       ]$json$::jsonb, '部门树拖拽移动输入。'),
      (-202608210030018, 'departmentChangeParentInput', '部门修改父级输入', 'DepartmentChangeParentCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"nodeId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"部门编号。"}},
         {"name":"parentId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"父部门编号。"}}
       ]$json$::jsonb, '部门修改父级输入。'),
      (-202608210030019, 'normalizedUserRegistration', '规范化注册信息', 'NormalizedUserRegistration', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"username","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"nickname","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"password","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"mobile","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}}
       ]$json$::jsonb, '校验并规范化后的用户注册信息。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.system.user', dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
    ':lib:biz:system-user', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-21 00:30:00', TIMESTAMP '2026-08-21 00:30:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind, visibility = EXCLUDED.visibility, source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode, excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description, update_time = EXCLUDED.update_time;

WITH contract_data(id, contract_code, name, class_name, path, description, operations) AS (
    VALUES
      (-202608210031001, 'authSms', '管理端短信认证服务', 'AuthSmsService', '/system/auth-sms', '管理端短信登录、验证码发送和密码重置。',
       $json$[
         {"operationCode":"login","name":"短信登录","path":"/system/auth-sms/login","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"mobile","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"code","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"usedIp","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.starter.security.SmsLoginIdentity","arguments":[],"nullable":false}}}},
         {"operationCode":"sendCode","name":"发送短信验证码","path":"/system/auth-sms/send-code","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"mobile","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"scene","location":"QUERY","required":false,"schema":{"type":"integer","format":"int32"}},{"name":"createIp","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"resetPassword","name":"短信重置密码","path":"/system/auth-sms/reset-password","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"mobile","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"code","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"password","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"usedIp","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210031002, 'departmentApplication', '部门应用服务', 'DepartmentService', '/system/dept-domain', '部门树查询、移动和父级调整。',
       $json$[
         {"operationCode":"findTree","name":"查询部门树","path":"/system/dept-domain/tree","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"keyword","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"modelCode":"systemDept","dtoCode":""}}}}},
         {"operationCode":"findBreadcrumb","name":"查询部门面包屑","path":"/system/dept-domain/breadcrumb","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"nodeId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"modelCode":"systemDept","dtoCode":""}}}}},
         {"operationCode":"changeParent","name":"修改部门父级","path":"/system/dept-domain/change-parent","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"departmentChangeParentInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"move","name":"移动部门","path":"/system/dept-domain/move","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"departmentMoveInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210031003, 'menuApplication', '菜单应用服务', 'MenuService', '/system/menu-domain', '菜单列表、树、移动和父级调整。',
       $json$[
         {"operationCode":"findList","name":"查询菜单列表","path":"/system/menu-domain/list","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"menuQuery"}}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"modelCode":"systemMenu","dtoCode":""}}}}},
         {"operationCode":"findSimpleList","name":"查询精简菜单列表","path":"/system/menu-domain/simple-list","method":"GET","implementation":"SERVICE_ONLY","responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"modelCode":"systemMenu","dtoCode":""}}}}},
         {"operationCode":"findTree","name":"查询菜单树","path":"/system/menu-domain/tree","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"keyword","location":"QUERY","required":false,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"modelCode":"systemMenu","dtoCode":""}}}}},
         {"operationCode":"findBreadcrumb","name":"查询菜单面包屑","path":"/system/menu-domain/breadcrumb","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"nodeId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"modelCode":"systemMenu","dtoCode":""}}}}},
         {"operationCode":"changeParent","name":"修改菜单父级","path":"/system/menu-domain/change-parent","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"menuChangeParentInput"}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"move","name":"移动菜单","path":"/system/menu-domain/move","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"menuMoveInput"}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210031004, 'permissionApplication', '权限分配服务', 'PermissionService', '/system/permission-domain', '角色菜单、数据范围和用户角色分配。',
       $json$[
         {"operationCode":"findRoleMenuIds","name":"查询角色菜单编号","path":"/system/permission-domain/role-menu-ids","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"roleId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"assignRoleMenus","name":"分配角色菜单","path":"/system/permission-domain/assign-role-menus","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"roleMenuAssignInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"assignRoleDataScope","name":"分配角色数据范围","path":"/system/permission-domain/assign-role-data-scope","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"roleDataScopeAssignInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"findUserRoleIds","name":"查询用户角色编号","path":"/system/permission-domain/user-role-ids","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"assignUserRoles","name":"分配用户角色","path":"/system/permission-domain/assign-user-roles","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"userRoleAssignInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210031005, 'roleApplication', '角色应用服务', 'RoleService', '/system/role-domain', '角色写入、删除和分页查询。',
       $json$[
         {"operationCode":"create","name":"创建角色","path":"/system/role-domain/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"role","location":"QUERY","required":true,"schema":{"typeRef":{"modelCode":"systemRole","dtoCode":""}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"systemRole","dtoCode":""}}}},
         {"operationCode":"upsert","name":"保存角色","path":"/system/role-domain/upsert","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"role","location":"QUERY","required":true,"schema":{"typeRef":{"modelCode":"systemRole","dtoCode":""}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"systemRole","dtoCode":""}}}},
         {"operationCode":"update","name":"更新角色","path":"/system/role-domain/update","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"role","location":"QUERY","required":true,"schema":{"typeRef":{"modelCode":"systemRole","dtoCode":""}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int32"}}},
         {"operationCode":"delete","name":"删除角色","path":"/system/role-domain/delete","method":"DELETE","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"deleteList","name":"批量删除角色","path":"/system/role-domain/delete-list","method":"DELETE","implementation":"SERVICE_ONLY","parameters":[{"name":"ids","location":"QUERY","required":true,"schema":{"type":"array","items":{"type":"integer","format":"int64"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"findPage","name":"分页查询角色","path":"/system/role-domain/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"rolePageQuery"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.system.user.generated.entity.SystemRole","arguments":[],"nullable":false}],"nullable":false}}}}
       ]$json$::jsonb),
      (-202608210031006, 'systemAuthentication', '系统用户认证服务', 'SystemAuthenticationService', '/system/authentication-domain', '系统用户登录认证与权限聚合。',
       $json$[
         {"operationCode":"authenticate","name":"认证系统用户","path":"/system/authentication-domain/authenticate","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"username","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"password","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":false,"schema":{"typeRef":{"dtoCode":"systemLoginIdentity"}}}},
         {"operationCode":"findPermissionSnapshot","name":"查询权限快照","path":"/system/authentication-domain/permission-snapshot","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":false,"schema":{"typeRef":{"dtoCode":"systemPermissionSnapshot"}}}}
       ]$json$::jsonb),
      (-202608210031007, 'userRegistration', '用户注册服务', 'UserRegistrationService', '/system/registration-domain', '校验配置并注册系统用户。',
       $json$[
         {"operationCode":"register","name":"注册用户","path":"/system/registration-domain/register","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.starter.security.RegistrationCommand","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.starter.security.RegisteredIdentity","arguments":[],"nullable":false}}}}
       ]$json$::jsonb),
      (-202608210031008, 'userApplication', '用户应用服务', 'UserService', '/system/user-domain', '用户写入、分页、状态、密码和个人资料管理。',
       $json$[
         {"operationCode":"create","name":"创建用户","path":"/system/user-domain/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"user","location":"QUERY","required":true,"schema":{"typeRef":{"modelCode":"systemUser","dtoCode":""}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"systemUser","dtoCode":""}}}},
         {"operationCode":"upsert","name":"保存用户","path":"/system/user-domain/upsert","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"user","location":"QUERY","required":true,"schema":{"typeRef":{"modelCode":"systemUser","dtoCode":""}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"systemUser","dtoCode":""}}}},
         {"operationCode":"update","name":"更新用户","path":"/system/user-domain/update","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"user","location":"QUERY","required":true,"schema":{"typeRef":{"modelCode":"systemUser","dtoCode":""}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int32"}}},
         {"operationCode":"findPage","name":"分页查询用户","path":"/system/user-domain/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"userPageQuery"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.system.user.generated.entity.SystemUser","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findSimpleList","name":"查询精简用户列表","path":"/system/user-domain/simple-list","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"modelCode":"systemUser","dtoCode":""}}}}},
         {"operationCode":"updatePassword","name":"更新用户密码","path":"/system/user-domain/update-password","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"userPasswordInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"updateStatus","name":"更新用户状态","path":"/system/user-domain/update-status","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"userStatusInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"findProfile","name":"查询个人资料","path":"/system/user-domain/profile","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":false,"schema":{"typeRef":{"modelCode":"systemUser","dtoCode":""}}}},
         {"operationCode":"updateProfile","name":"更新个人资料","path":"/system/user-domain/profile","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"userProfileUpdateInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"updateProfilePassword","name":"更新个人密码","path":"/system/user-domain/profile-password","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"userProfilePasswordInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210031009, 'passwordHasher', '密码哈希器', 'PasswordHasher', '/system/password-hasher', '密码哈希和摘要匹配 SPI。',
       $json$[
         {"operationCode":"hash","name":"计算密码摘要","path":"/system/password-hasher/hash","method":"POST","implementation":"SERVICE_ONLY","suspending":false,"parameters":[{"name":"rawPassword","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"type":"string"}}},
         {"operationCode":"matches","name":"匹配密码摘要","path":"/system/password-hasher/matches","method":"POST","implementation":"SERVICE_ONLY","suspending":false,"parameters":[{"name":"rawPassword","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"encodedPassword","location":"QUERY","required":false,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210031010, 'userImportCompletionPublisher', '用户导入完成发布器', 'UserImportCompletionPublisher', '/system/user-import-completion', '发布用户导入完成通知。',
       $json$[
         {"operationCode":"publish","name":"发布导入完成通知","path":"/system/user-import-completion/publish","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"notification","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"userImportCompletedNotification"}}}]}
       ]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT
    contract_data.id, contract_data.contract_code, contract_data.name,
    'site.addzero.biz.system.user', contract_data.class_name, contract_data.path,
    ':lib:biz:system-user', 1, 1, contract_data.description, contract_data.operations,
    TIMESTAMP '2026-08-21 00:30:00', TIMESTAMP '2026-08-21 00:30:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    path = EXCLUDED.path, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description,
    operations = EXCLUDED.operations, update_time = EXCLUDED.update_time;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'packageName' = 'site.addzero.biz.system.user'
                      AND feature.value ->> 'targetModule' = ':lib:biz:system-user'
                    THEN feature.value || jsonb_build_object(
                        'dtoCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY[
                                    'rolePageQuery', 'menuQuery', 'menuMoveInput', 'menuChangeParentInput',
                                    'roleMenuAssignInput', 'roleDataScopeAssignInput', 'userRoleAssignInput',
                                    'systemLoginIdentity', 'systemPermissionSnapshot', 'systemUserExcelCatalog',
                                    'userImportCompletedNotification', 'userPasswordInput', 'userStatusInput',
                                    'userProfileUpdateInput', 'userProfilePasswordInput', 'userPageQuery',
                                    'departmentMoveInput', 'departmentChangeParentInput', 'normalizedUserRegistration'
                                ])
                            ) dto_codes
                        ),
                        'contractCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY[
                                    'authSms', 'departmentApplication', 'menuApplication', 'permissionApplication',
                                    'roleApplication', 'systemAuthentication', 'userRegistration', 'userApplication',
                                    'passwordHasher', 'userImportCompletionPublisher'
                                ])
                            ) contract_codes
                        )
                    )
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        )
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 00:30:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'packageName' = 'site.addzero.biz.system.user'
      AND feature ->> 'targetModule' = ':lib:biz:system-user'
);
