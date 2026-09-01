WITH model_data(id, model_code, name, class_name, table_name, description) AS (
    VALUES
      (-202608210020001, 'oauth2Approve', 'OAuth2 授权批准记录', 'OAuth2Approve', 'system_oauth2_approve', 'OAuth2 用户对客户端授权范围的批准记录。'),
      (-202608210020002, 'oauth2Code', 'OAuth2 授权码', 'OAuth2Code', 'system_oauth2_code', 'OAuth2 一次性授权码。'),
      (-202608210020003, 'oauth2RefreshToken', 'OAuth2 刷新令牌', 'OAuth2RefreshToken', 'system_oauth2_refresh_token', 'OAuth2 刷新令牌。')
)
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, route_config, remark
)
SELECT
    model_data.id, TIMESTAMP '2026-08-21 00:20:00', TIMESTAMP '2026-08-21 00:20:00',
    model_data.model_code, model_data.name, 'site.addzero.biz.system.oauth2', model_data.class_name,
    model_data.table_name, 'ENTITY', 1, 1, ':lib:biz:system-oauth2',
    '{"sourceMode":"GENERATED","baseMode":"DEFAULT"}'::jsonb,
    jsonb_build_object(
        'packageName', 'site.addzero.biz.system.oauth2',
        'qualifiedName', 'site.addzero.biz.system.oauth2.generated.entity.' || model_data.class_name,
        'className', model_data.class_name,
        'description', model_data.description,
        'path', '/system/' || replace(model_data.model_code, 'oauth2', 'oauth2-'),
        'aliasPaths', '[]'::jsonb,
        'fetchPaths', '[]'::jsonb,
        'excludePaths', '[]'::jsonb,
        'enabledOperations', '[]'::jsonb,
        'properties', '[]'::jsonb,
        'queryFields', '[]'::jsonb
    ),
    '实体源码由版本化低代码元数据生成，不暴露通用 CRUD。'
FROM model_data
ON CONFLICT (model_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    table_name = EXCLUDED.table_name,
    model_type = EXCLUDED.model_type,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    target_module = EXCLUDED.target_module,
    entity_config = EXCLUDED.entity_config,
    route_config = EXCLUDED.route_config,
    remark = EXCLUDED.remark;

WITH field_data(model_code, order_no, field_code, label, kotlin_type, db_column, required, serialized, natural_key) AS (
    VALUES
      ('oauth2Approve', 1, 'tenantId', '租户编号', 'Long', 'tenant_id', false, false, false),
      ('oauth2Approve', 2, 'userId', '用户编号', 'Long', 'user_id', true, false, false),
      ('oauth2Approve', 3, 'userType', '用户类型', 'Int', 'user_type', true, false, false),
      ('oauth2Approve', 4, 'clientId', '客户端编号', 'String', 'client_id', true, false, false),
      ('oauth2Approve', 5, 'scope', '授权范围', 'String', 'scope', true, false, false),
      ('oauth2Approve', 6, 'approved', '是否批准', 'Boolean', 'approved', true, false, false),
      ('oauth2Approve', 7, 'expiresTime', '过期时间', 'java.time.LocalDateTime', 'expires_time', true, false, false),
      ('oauth2Code', 1, 'tenantId', '租户编号', 'Long', 'tenant_id', false, false, false),
      ('oauth2Code', 2, 'userId', '用户编号', 'Long', 'user_id', true, false, false),
      ('oauth2Code', 3, 'userType', '用户类型', 'Int', 'user_type', true, false, false),
      ('oauth2Code', 4, 'code', '授权码', 'String', 'code', true, false, true),
      ('oauth2Code', 5, 'clientId', '客户端编号', 'String', 'client_id', true, false, false),
      ('oauth2Code', 6, 'scopes', '授权范围', 'List<String>', 'scopes', false, true, false),
      ('oauth2Code', 7, 'expiresTime', '过期时间', 'java.time.LocalDateTime', 'expires_time', true, false, false),
      ('oauth2Code', 8, 'redirectUri', '重定向地址', 'String', 'redirect_uri', false, false, false),
      ('oauth2Code', 9, 'state', '状态值', 'String', 'state', false, false, false),
      ('oauth2RefreshToken', 1, 'tenantId', '租户编号', 'Long', 'tenant_id', false, false, false),
      ('oauth2RefreshToken', 2, 'userId', '用户编号', 'Long', 'user_id', true, false, false),
      ('oauth2RefreshToken', 3, 'refreshToken', '刷新令牌', 'String', 'refresh_token', true, false, true),
      ('oauth2RefreshToken', 4, 'userType', '用户类型', 'Int', 'user_type', true, false, false),
      ('oauth2RefreshToken', 5, 'clientId', '客户端编号', 'String', 'client_id', true, false, false),
      ('oauth2RefreshToken', 6, 'scopes', '授权范围', 'List<String>', 'scopes', false, true, false),
      ('oauth2RefreshToken', 7, 'expiresTime', '过期时间', 'java.time.LocalDateTime', 'expires_time', true, false, false)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized, natural_key
)
SELECT
    -202608210021000 - row_number() OVER (ORDER BY model.id, field_data.order_no),
    TIMESTAMP '2026-08-21 00:20:00', TIMESTAMP '2026-08-21 00:20:00',
    model.id, field_data.order_no, field_data.field_code, field_data.label, field_data.kotlin_type,
    field_data.db_column, field_data.required, false, false, '', field_data.serialized, field_data.natural_key
FROM field_data
JOIN lowcode_model model ON model.model_code = field_data.model_code
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control,
    serialized = EXCLUDED.serialized,
    natural_key = EXCLUDED.natural_key;

WITH dto_data(id, dto_code, name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (-202608210022001, 'oauth2ClientCredentials', 'OAuth2 客户端身份', 'OAuth2ClientCredentials', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"clientId","sourcePath":"clientId","nullability":"NON_NULL","schema":{"type":"string","description":"客户端编号。"}},
         {"name":"clientSecret","sourcePath":"clientSecret","nullability":"NON_NULL","schema":{"type":"string","description":"客户端密钥。"}}
       ]$json$::jsonb, 'OAuth2 客户端身份。'),
      (-202608210022002, 'oauth2TokenExchangeInput', 'OAuth2 令牌交换输入', 'OAuth2TokenExchangeRequest', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"grantType","sourcePath":"grantType","nullability":"NON_NULL","schema":{"type":"string","description":"授权类型。"}},
         {"name":"code","sourcePath":"code","nullability":"NULLABLE","schema":{"type":"string","description":"授权码。"}},
         {"name":"redirectUri","sourcePath":"redirectUri","nullability":"NULLABLE","schema":{"type":"string","description":"重定向地址。"}},
         {"name":"state","sourcePath":"state","nullability":"NULLABLE","schema":{"type":"string","description":"状态值。"}},
         {"name":"username","sourcePath":"username","nullability":"NULLABLE","schema":{"type":"string","description":"用户账号。"}},
         {"name":"password","sourcePath":"password","nullability":"NULLABLE","schema":{"type":"string","description":"用户密码。"}},
         {"name":"scope","sourcePath":"scope","nullability":"NULLABLE","schema":{"type":"string","description":"以空格分隔的授权范围。"}},
         {"name":"refreshToken","sourcePath":"refreshToken","nullability":"NULLABLE","schema":{"type":"string","description":"刷新令牌。"}}
       ]$json$::jsonb, 'OAuth2 令牌交换请求。'),
      (-202608210022003, 'oauth2AccessTokenOutput', 'OAuth2 访问令牌输出', 'OAuth2AccessTokenResponse', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"accessToken","sourcePath":"accessToken","nullability":"NON_NULL","schema":{"type":"string","description":"访问令牌。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"access_token"}]}]},
         {"name":"refreshToken","sourcePath":"refreshToken","nullability":"NON_NULL","schema":{"type":"string","description":"刷新令牌。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"refresh_token"}]}]},
         {"name":"tokenType","sourcePath":"tokenType","nullability":"NON_NULL","schema":{"type":"string","description":"令牌类型。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"token_type"}]}]},
         {"name":"expiresIn","sourcePath":"expiresIn","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"剩余有效秒数。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"expires_in"}]}]},
         {"name":"scope","sourcePath":"scope","nullability":"NULLABLE","schema":{"type":"string","description":"以空格分隔的授权范围。"}}
       ]$json$::jsonb, 'OAuth2 访问令牌响应。'),
      (-202608210022004, 'oauth2TokenIntrospectionOutput', 'OAuth2 令牌校验输出', 'OAuth2TokenIntrospectionResponse', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"userId","sourcePath":"userId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"用户编号。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"user_id"}]}]},
         {"name":"userType","sourcePath":"userType","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"用户类型。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"user_type"}]}]},
         {"name":"tenantId","sourcePath":"tenantId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"租户编号。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"tenant_id"}]}]},
         {"name":"clientId","sourcePath":"clientId","nullability":"NON_NULL","schema":{"type":"string","description":"客户端编号。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"client_id"}]}]},
         {"name":"scopes","sourcePath":"scopes","nullability":"NON_NULL","schema":{"type":"array","items":{"type":"string"},"description":"授权范围。"}},
         {"name":"accessToken","sourcePath":"accessToken","nullability":"NON_NULL","schema":{"type":"string","description":"访问令牌。"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"access_token"}]}]},
         {"name":"exp","sourcePath":"exp","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"过期时间戳，单位秒。"}}
       ]$json$::jsonb, 'OAuth2 令牌校验响应。'),
      (-202608210022005, 'oauth2AuthorizationClientOutput', 'OAuth2 授权页客户端输出', 'OAuth2AuthorizationClient', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"name","sourcePath":"name","nullability":"NON_NULL","schema":{"type":"string","description":"应用名称。"}},
         {"name":"logo","sourcePath":"logo","nullability":"NON_NULL","schema":{"type":"string","description":"应用图标。"}}
       ]$json$::jsonb, 'OAuth2 授权页客户端信息。'),
      (-202608210022006, 'oauth2ScopeApprovalOutput', 'OAuth2 授权范围确认输出', 'OAuth2ScopeApproval', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"key","sourcePath":"key","nullability":"NON_NULL","schema":{"type":"string","description":"授权范围标识。"}},
         {"name":"value","sourcePath":"value","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否已批准。"}}
       ]$json$::jsonb, 'OAuth2 授权范围确认状态。'),
      (-202608210022007, 'oauth2AuthorizationInfoOutput', 'OAuth2 授权页输出', 'OAuth2AuthorizationInfo', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"client","sourcePath":"client","nullability":"NON_NULL","schema":{"typeRef":{"dtoCode":"oauth2AuthorizationClientOutput"},"description":"客户端信息。"}},
         {"name":"scopes","sourcePath":"scopes","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"dtoCode":"oauth2ScopeApprovalOutput"}},"description":"授权范围及确认状态。"}}
       ]$json$::jsonb, 'OAuth2 授权页信息。'),
      (-202608210022008, 'oauth2AuthorizationInput', 'OAuth2 授权确认输入', 'OAuth2AuthorizationRequest', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"responseType","sourcePath":"responseType","nullability":"NON_NULL","schema":{"type":"string","description":"响应类型。"}},
         {"name":"clientId","sourcePath":"clientId","nullability":"NON_NULL","schema":{"type":"string","description":"客户端编号。"}},
         {"name":"scope","sourcePath":"scope","nullability":"NULLABLE","schema":{"type":"string","description":"授权范围确认 JSON。"}},
         {"name":"redirectUri","sourcePath":"redirectUri","nullability":"NON_NULL","schema":{"type":"string","description":"重定向地址。"}},
         {"name":"autoApprove","sourcePath":"autoApprove","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否使用历史批准记录自动授权。"}},
         {"name":"state","sourcePath":"state","nullability":"NULLABLE","schema":{"type":"string","description":"状态值。"}}
       ]$json$::jsonb, 'OAuth2 授权确认请求。'),
      (-202608210022009, 'oauth2BearerPrincipal', 'OAuth2 Bearer 主体', 'OAuth2BearerPrincipal', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"login","sourcePath":"login","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.platform.core.LoginPrincipal","arguments":[],"nullable":false}},
         {"name":"scopes","sourcePath":"scopes","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}}
       ]$json$::jsonb, 'OAuth2 Bearer 认证后得到的主体。'),
      (-202608210022010, 'oauth2UserUpdateInput', 'OAuth2 用户更新输入', 'OAuth2UserUpdateCommand', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"nickname","sourcePath":"nickname","nullability":"NULLABLE","schema":{"type":"string","description":"用户昵称。"}},
         {"name":"email","sourcePath":"email","nullability":"NULLABLE","schema":{"type":"string","description":"用户邮箱。"}},
         {"name":"mobile","sourcePath":"mobile","nullability":"NULLABLE","schema":{"type":"string","description":"手机号码。"}},
         {"name":"sex","sourcePath":"sex","nullability":"NULLABLE","schema":{"type":"string","description":"用户性别。"}}
       ]$json$::jsonb, 'OAuth2 用户信息更新请求。'),
      (-202608210022011, 'oauth2TokenSnapshot', 'OAuth2 令牌快照', 'OAuth2TokenSnapshot', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"accessToken","sourcePath":"accessToken","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"refreshToken","sourcePath":"refreshToken","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"userId","sourcePath":"userId","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"userType","sourcePath":"userType","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"clientId","sourcePath":"clientId","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"scopes","sourcePath":"scopes","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"expiresTime","sourcePath":"expiresTime","nullability":"NON_NULL","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":false}},
         {"name":"tenantId","sourcePath":"tenantId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}}
       ]$json$::jsonb, '授权服务内部使用的令牌快照。'),
      (-202608210022012, 'oauth2RequestParameters', 'OAuth2 请求参数', 'OAuth2RequestParameters', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"query","sourcePath":"query","nullability":"NON_NULL","kotlinType":{"qualifiedName":"io.ktor.http.Parameters","arguments":[],"nullable":false}},
         {"name":"form","sourcePath":"form","nullability":"NON_NULL","kotlinType":{"qualifiedName":"io.ktor.http.Parameters","arguments":[],"nullable":false}}
       ]$json$::jsonb, '合并查询参数和表单参数的内部结构。'),
      (-202608210022013, 'oauth2TokenPageRequest', 'OAuth2 令牌分页请求', 'OAuth2TokenPageRequest', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"pageNo","sourcePath":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"pageSize","sourcePath":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
       ]$json$::jsonb, '校验后的 OAuth2 令牌分页参数。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.system.oauth2', dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
    ':lib:biz:system-oauth2', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-21 00:20:00', TIMESTAMP '2026-08-21 00:20:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    visibility = EXCLUDED.visibility,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

WITH contract_data(id, contract_code, name, class_name, path, description, operations) AS (
    VALUES
      (-202608210023001, 'oauth2Authorization', 'OAuth2 对外授权服务', 'OAuth2AuthorizationService', '/system/oauth2', 'OAuth2 令牌交换、校验和授权能力。',
       $json$[
         {"operationCode":"exchangeToken","name":"交换访问令牌","path":"/system/oauth2/token","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"credentials","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"oauth2ClientCredentials"}}}],"requestBody":{"required":true,"schema":{"typeRef":{"dtoCode":"oauth2TokenExchangeInput"}}},"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"oauth2AccessTokenOutput"}}}},
         {"operationCode":"revokeToken","name":"撤销访问令牌","path":"/system/oauth2/token/revoke","method":"DELETE","implementation":"SERVICE_ONLY","parameters":[{"name":"credentials","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"oauth2ClientCredentials"}}},{"name":"token","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"checkToken","name":"校验访问令牌","path":"/system/oauth2/check-token","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"credentials","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"oauth2ClientCredentials"}}},{"name":"token","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"oauth2TokenIntrospectionOutput"}}}},
         {"operationCode":"findAuthorizationInfo","name":"查询授权页信息","path":"/system/oauth2/authorize/info","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"principal","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.LoginPrincipal","arguments":[],"nullable":false}}},{"name":"clientId","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"oauth2AuthorizationInfoOutput"}}}},
         {"operationCode":"authorize","name":"确认 OAuth2 授权","path":"/system/oauth2/authorize","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"principal","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.LoginPrincipal","arguments":[],"nullable":false}}}],"requestBody":{"required":true,"schema":{"typeRef":{"dtoCode":"oauth2AuthorizationInput"}}},"responseBody":{"required":false,"schema":{"type":"string"}}}
       ]$json$::jsonb),
      (-202608210023002, 'oauth2User', 'OAuth2 用户资料服务', 'OAuth2UserService', '/system/oauth2/user', '查询和修改 OAuth2 授权用户资料。',
       $json$[
         {"operationCode":"findUser","name":"查询用户资料","path":"/system/oauth2/user/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.system.user.generated.entity.SystemUser","arguments":[],"nullable":false}}}},
         {"operationCode":"updateUser","name":"更新用户资料","path":"/system/oauth2/user/update","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}}],"requestBody":{"required":true,"schema":{"typeRef":{"dtoCode":"oauth2UserUpdateInput"}}},"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210023003, 'oauth2TokenAdmin', 'OAuth2 管理端令牌服务', 'OAuth2TokenAdminService', '/system/oauth2-token', '分页查询和撤销 OAuth2 访问令牌。',
       $json$[
         {"operationCode":"findPage","name":"分页查询访问令牌","path":"/system/oauth2-token/page","method":"GET","implementation":"SERVICE_ONLY","callContext":true,"parameters":[{"name":"pageNo","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}},{"name":"pageSize","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.system.oauth2.generated.entity.OAuth2AccessToken","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"revoke","name":"撤销访问令牌","path":"/system/oauth2-token/delete","method":"DELETE","implementation":"SERVICE_ONLY","callContext":true,"parameters":[{"name":"accessToken","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"revokeAll","name":"批量撤销访问令牌","path":"/system/oauth2-token/delete-list","method":"DELETE","implementation":"SERVICE_ONLY","callContext":true,"parameters":[{"name":"accessTokens","location":"QUERY","required":true,"schema":{"type":"array","items":{"type":"string"}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210023004, 'oauth2BearerAuthenticator', 'OAuth2 Bearer 认证器', 'OAuth2BearerAuthenticator', '/system/oauth2/bearer', '使用 opaque access token 解析 OAuth2 主体。',
       $json$[
         {"operationCode":"authenticate","name":"解析 Bearer 主体","path":"/system/oauth2/bearer/authenticate","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"token","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":false,"schema":{"typeRef":{"dtoCode":"oauth2BearerPrincipal"}}}}
       ]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT
    contract_data.id, contract_data.contract_code, contract_data.name,
    'site.addzero.biz.system.oauth2', contract_data.class_name, contract_data.path,
    ':lib:biz:system-oauth2', 1, 1, contract_data.description, contract_data.operations,
    TIMESTAMP '2026-08-21 00:20:00', TIMESTAMP '2026-08-21 00:20:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations,
    update_time = EXCLUDED.update_time;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'packageName' = 'site.addzero.biz.system.oauth2'
                      AND feature.value ->> 'targetModule' = ':lib:biz:system-oauth2'
                    THEN feature.value || jsonb_build_object(
                        'modelCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'modelCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY['oauth2Approve', 'oauth2Code', 'oauth2RefreshToken'])
                            ) model_codes
                        ),
                        'dtoCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY[
                                    'oauth2ClientCredentials', 'oauth2TokenExchangeInput', 'oauth2AccessTokenOutput',
                                    'oauth2TokenIntrospectionOutput', 'oauth2AuthorizationClientOutput',
                                    'oauth2ScopeApprovalOutput', 'oauth2AuthorizationInfoOutput', 'oauth2AuthorizationInput',
                                    'oauth2BearerPrincipal', 'oauth2UserUpdateInput', 'oauth2TokenSnapshot',
                                    'oauth2RequestParameters', 'oauth2TokenPageRequest'
                                ])
                            ) dto_codes
                        ),
                        'contractCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY[
                                    'oauth2Authorization', 'oauth2User', 'oauth2TokenAdmin', 'oauth2BearerAuthenticator'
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
    update_time = TIMESTAMP '2026-08-21 00:20:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'packageName' = 'site.addzero.biz.system.oauth2'
      AND feature ->> 'targetModule' = ':lib:biz:system-oauth2'
);
