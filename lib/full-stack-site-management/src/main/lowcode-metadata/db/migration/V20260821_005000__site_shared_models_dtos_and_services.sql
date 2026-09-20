WITH model_data(id, model_code, name, package_name, class_name, table_name, entity_config, description) AS (
    VALUES
      (-202608210050001, 'siteRecord', '站点审计记录', 'site.addzero.biz.site.common', 'SiteRecord', 'site_record',
       $json$ {
         "sourceMode":"GENERATED",
         "baseMode":"INHERITED",
         "superTypes":[
           "site.addzero.platform.persistence.model.BaseDateTime",
           "site.addzero.platform.persistence.model.generated.entity.BaseAudit"
         ],
         "inheritedProperties":[
           {"name":"createTime","kotlinType":"java.time.LocalDateTime","dbColumn":"create_time","required":true,"id":false,"description":"创建时间"},
           {"name":"updateTime","kotlinType":"java.time.LocalDateTime","dbColumn":"update_time","required":false,"id":false,"description":"更新时间"},
           {"name":"updater","kotlinType":"site.addzero.biz.system.user.generated.entity.SystemUser","storageKotlinType":"Long","dbColumn":"updater","required":false,"id":false,"description":"更新人"},
           {"name":"creator","kotlinType":"site.addzero.biz.system.user.generated.entity.SystemUser","storageKotlinType":"Long","dbColumn":"creator","required":false,"id":false,"description":"创建人"}
         ],
         "fieldAnnotations":{
           "id":[
             {"qualifiedName":"org.babyfish.jimmer.sql.Id","arguments":[]},
             {"qualifiedName":"org.babyfish.jimmer.sql.GeneratedValue","arguments":[{"name":"strategy","kind":"ENUM","value":"org.babyfish.jimmer.sql.GenerationType.IDENTITY"}]}
           ]
         }
       }$json$::jsonb,
       '站点实体共用的自增主键、时间和用户审计能力。'),
      (-202608210050002, 'softDeletableSiteRecord', '站点软删除记录', 'site.addzero.biz.site.common', 'SoftDeletableSiteRecord', 'soft_deletable_site_record',
       $json$ {
         "sourceMode":"GENERATED",
         "baseMode":"INHERITED",
         "superTypes":["site.addzero.biz.site.common.generated.entity.SiteRecord"],
         "inheritedProperties":[
           {"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true,"description":"主键"},
           {"name":"createTime","kotlinType":"java.time.LocalDateTime","dbColumn":"create_time","required":true,"id":false,"description":"创建时间"},
           {"name":"updateTime","kotlinType":"java.time.LocalDateTime","dbColumn":"update_time","required":false,"id":false,"description":"更新时间"},
           {"name":"updater","kotlinType":"site.addzero.biz.system.user.generated.entity.SystemUser","storageKotlinType":"Long","dbColumn":"updater","required":false,"id":false,"description":"更新人"},
           {"name":"creator","kotlinType":"site.addzero.biz.system.user.generated.entity.SystemUser","storageKotlinType":"Long","dbColumn":"creator","required":false,"id":false,"description":"创建人"}
         ],
         "fieldAnnotations":{
           "deletedAt":[{"qualifiedName":"org.babyfish.jimmer.sql.LogicalDeleted","arguments":[{"kind":"STRING","value":"now"}]}]
         }
       }$json$::jsonb,
       '站点实体共用的软删除时间能力。'),
      (-202608210050003, 'richContent', '站点富文本内容', 'site.addzero.biz.site.content', 'RichContent', 'rich_content',
       $json$ {
         "sourceMode":"GENERATED",
         "baseMode":"INHERITED",
         "superTypes":["site.addzero.biz.site.common.generated.entity.SoftDeletableSiteRecord"],
         "inheritedProperties":[
           {"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true,"description":"主键"},
           {"name":"createTime","kotlinType":"java.time.LocalDateTime","dbColumn":"create_time","required":true,"id":false,"description":"创建时间"},
           {"name":"updateTime","kotlinType":"java.time.LocalDateTime","dbColumn":"update_time","required":false,"id":false,"description":"更新时间"},
           {"name":"updater","kotlinType":"site.addzero.biz.system.user.generated.entity.SystemUser","storageKotlinType":"Long","dbColumn":"updater","required":false,"id":false,"description":"更新人"},
           {"name":"creator","kotlinType":"site.addzero.biz.system.user.generated.entity.SystemUser","storageKotlinType":"Long","dbColumn":"creator","required":false,"id":false,"description":"创建人"},
           {"name":"deletedAt","kotlinType":"java.time.LocalDateTime","dbColumn":"deleted_at","required":false,"id":false,"description":"软删除时间"}
         ]
       }$json$::jsonb,
       '产品和解决方案共用的富文本内容字段。')
)
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, route_config, remark
)
SELECT
    model_data.id, TIMESTAMP '2026-08-21 00:50:00', TIMESTAMP '2026-08-21 00:50:00',
    model_data.model_code, model_data.name, model_data.package_name, model_data.class_name,
    model_data.table_name, 'MAPPED_SUPERCLASS', 1, 1, ':lib:biz:offcial',
    model_data.entity_config, NULL, model_data.description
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

WITH field_data(model_code, order_no, field_code, label, kotlin_type, db_column, required) AS (
    VALUES
      ('siteRecord', 1, 'id', '主键', 'Long', 'id', true),
      ('softDeletableSiteRecord', 1, 'deletedAt', '删除时间', 'java.time.LocalDateTime', 'deleted_at', false),
      ('richContent', 1, 'name', '内容名称', 'String', 'name', true),
      ('richContent', 2, 'category', '内容分类', 'String', 'category', false),
      ('richContent', 3, 'summary', '内容摘要', 'String', 'summary', false),
      ('richContent', 4, 'detailHtml', '详情 HTML 内容', 'String', 'detail_html', false),
      ('richContent', 5, 'sortOrder', '展示顺序', 'Int', 'sort_order', true),
      ('richContent', 6, 'enabled', '是否启用公开展示', 'Boolean', 'enabled', true)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized, natural_key
)
SELECT
    -202608210051000 - row_number() OVER (ORDER BY model.id, field_data.order_no),
    TIMESTAMP '2026-08-21 00:50:00', TIMESTAMP '2026-08-21 00:50:00',
    model.id, field_data.order_no, field_data.field_code, field_data.label, field_data.kotlin_type,
    field_data.db_column, field_data.required, false, false, '', false, false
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

INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, join_table_join_column,
    join_table_inverse_column, required, list_visible, form_visible, dissociate_action
)
SELECT
    -202608210052001, TIMESTAMP '2026-08-21 00:50:00', TIMESTAMP '2026-08-21 00:50:00',
    source.id, 7, 'coverFile', '封面图片文件', 'MANY_TO_ONE', target.id, 'cover_file_id',
    NULL, NULL, NULL, NULL, false, false, false, 'NONE'
FROM lowcode_model source
JOIN lowcode_model target ON target.model_code = 'storedFile'
WHERE source.model_code = 'richContent'
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    dissociate_action = EXCLUDED.dissociate_action;

UPDATE lowcode_model
SET entity_config = replace(
        replace(
            replace(
                entity_config::text,
                'site.addzero.biz.site.common.SoftDeletableSiteRecord',
                'site.addzero.biz.site.common.generated.entity.SoftDeletableSiteRecord'
            ),
            'site.addzero.biz.site.common.SiteRecord',
            'site.addzero.biz.site.common.generated.entity.SiteRecord'
        ),
        'site.addzero.biz.site.content.RichContent',
        'site.addzero.biz.site.content.generated.entity.RichContent'
    )::jsonb,
    update_time = TIMESTAMP '2026-08-21 00:50:00'
WHERE target_module = ':lib:biz:offcial'
  AND model_code NOT IN ('siteRecord', 'softDeletableSiteRecord', 'richContent')
  AND (
      entity_config::text LIKE '%site.addzero.biz.site.common.SoftDeletableSiteRecord%'
      OR entity_config::text LIKE '%site.addzero.biz.site.common.SiteRecord%'
      OR entity_config::text LIKE '%site.addzero.biz.site.content.RichContent%'
  );

WITH dto_data(id, dto_code, name, package_name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (-202608210053001, 'historyOutput', '发展历程输出', 'site.addzero.biz.site.about', 'HistoryOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"记录编号。"}},
         {"name":"yearLabel","nullability":"NON_NULL","schema":{"type":"string","description":"年份标签。"}},
         {"name":"title","nullability":"NULLABLE","schema":{"type":"string","description":"标题。"}},
         {"name":"description","nullability":"NULLABLE","schema":{"type":"string","description":"说明。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}}
       ]$json$::jsonb, '公司发展历程公开输出。'),
      (-202608210053002, 'certificateOutput', '资质证书输出', 'site.addzero.biz.site.about', 'CertificateOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"记录编号。"}},
         {"name":"name","nullability":"NON_NULL","schema":{"type":"string","description":"证书名称。"}},
         {"name":"imageUrl","nullability":"NON_NULL","schema":{"type":"string","description":"图片地址。"}},
         {"name":"description","nullability":"NULLABLE","schema":{"type":"string","description":"说明。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}}
       ]$json$::jsonb, '公司资质证书公开输出。'),
      (-202608210053003, 'richContentListOutput', '富文本内容列表输出', 'site.addzero.biz.site.content', 'RichContentListOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"内容编号。"}},
         {"name":"name","nullability":"NON_NULL","schema":{"type":"string","description":"内容名称。"}},
         {"name":"category","nullability":"NULLABLE","schema":{"type":"string","description":"内容分类。"}},
         {"name":"summary","nullability":"NULLABLE","schema":{"type":"string","description":"内容摘要。"}},
         {"name":"coverUrl","nullability":"NULLABLE","schema":{"type":"string","description":"封面地址。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}},
         {"name":"updateTime","nullability":"NULLABLE","schema":{"type":"string","description":"更新时间。"}}
       ]$json$::jsonb, '产品与解决方案列表输出。'),
      (-202608210053004, 'richContentDetailOutput', '富文本内容详情输出', 'site.addzero.biz.site.content', 'RichContentDetailOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"内容编号。"}},
         {"name":"name","nullability":"NON_NULL","schema":{"type":"string","description":"内容名称。"}},
         {"name":"category","nullability":"NULLABLE","schema":{"type":"string","description":"内容分类。"}},
         {"name":"summary","nullability":"NULLABLE","schema":{"type":"string","description":"内容摘要。"}},
         {"name":"coverUrl","nullability":"NULLABLE","schema":{"type":"string","description":"封面地址。"}},
         {"name":"detailHtml","nullability":"NULLABLE","schema":{"type":"string","description":"详情 HTML。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}},
         {"name":"createTime","nullability":"NULLABLE","schema":{"type":"string","description":"创建时间。"}},
         {"name":"updateTime","nullability":"NULLABLE","schema":{"type":"string","description":"更新时间。"}}
       ]$json$::jsonb, '产品与解决方案详情输出。'),
      (-202608210053005, 'dashboardOutput', '内容看板输出', 'site.addzero.biz.site.dashboard', 'DashboardOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"modules","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"dtoCode":"dashboardModuleOutput"}},"description":"内容模块。"}},
         {"name":"counts","nullability":"NON_NULL","schema":{"typeRef":{"dtoCode":"dashboardCountsOutput"},"description":"汇总统计。"}}
       ]$json$::jsonb, '内容管理看板输出。'),
      (-202608210053006, 'dashboardModuleOutput', '看板模块输出', 'site.addzero.biz.site.dashboard', 'DashboardModuleOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"key","nullability":"NON_NULL","schema":{"type":"string","description":"模块标识。"}},
         {"name":"title","nullability":"NON_NULL","schema":{"type":"string","description":"模块标题。"}},
         {"name":"description","nullability":"NON_NULL","schema":{"type":"string","description":"模块说明。"}},
         {"name":"route","nullability":"NON_NULL","schema":{"type":"string","description":"管理路由。"}},
         {"name":"apiPrefix","nullability":"NON_NULL","schema":{"type":"string","description":"接口前缀。"}},
         {"name":"category","nullability":"NULLABLE","schema":{"type":"string","description":"内容分类。"},"defaultValue":{"kind":"NULL"}},
         {"name":"manageable","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否可管理。"},"defaultValue":{"kind":"BOOLEAN","value":"true"}},
         {"name":"totalCount","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"总数。"},"defaultValue":{"kind":"INTEGER","value":"0"}},
         {"name":"enabledCount","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"启用数。"},"defaultValue":{"kind":"INTEGER","value":"0"}},
         {"name":"publishedCount","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"发布数。"},"defaultValue":{"kind":"NULL"}},
         {"name":"draftCount","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"草稿数。"},"defaultValue":{"kind":"NULL"}}
       ]$json$::jsonb, '内容管理看板模块输出。'),
      (-202608210053007, 'dashboardCountsOutput', '看板汇总输出', 'site.addzero.biz.site.dashboard', 'DashboardCountsOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"products","nullability":"NON_NULL","schema":{"typeRef":{"dtoCode":"contentCountOutput"},"description":"产品统计。"}},
         {"name":"solutions","nullability":"NON_NULL","schema":{"typeRef":{"dtoCode":"contentCountOutput"},"description":"解决方案统计。"}},
         {"name":"news","nullability":"NON_NULL","schema":{"typeRef":{"dtoCode":"newsCountOutput"},"description":"新闻统计。"}},
         {"name":"about","nullability":"NON_NULL","schema":{"typeRef":{"dtoCode":"contentCountOutput"},"description":"关于我们统计。"}}
       ]$json$::jsonb, '内容管理看板汇总输出。'),
      (-202608210053008, 'contentCountOutput', '内容数量输出', 'site.addzero.biz.site.dashboard', 'ContentCountOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"total","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"总数。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"启用数。"}}
       ]$json$::jsonb, '通用内容数量输出。'),
      (-202608210053009, 'newsCountOutput', '新闻数量输出', 'site.addzero.biz.site.dashboard', 'NewsCountOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"total","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"总数。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"启用数。"}},
         {"name":"published","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"发布数。"}},
         {"name":"draft","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"草稿数。"}},
         {"name":"companyNews","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"企业新闻数。"}},
         {"name":"industryNews","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"行业动态数。"}}
       ]$json$::jsonb, '新闻数量输出。'),
      (-202608210053010, 'newsCategoryCount', '新闻分类统计', 'site.addzero.biz.site.dashboard', 'NewsCategoryCount', 'STRUCTURE', 'INTERNAL',
       $json$[
         {"name":"total","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"enabled","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"published","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"draft","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}
       ]$json$::jsonb, '看板内部新闻分类统计。'),
      (-202608210053011, 'bannerOutput', '首页轮播输出', 'site.addzero.biz.site.home', 'BannerOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"轮播编号。"}},
         {"name":"title","nullability":"NON_NULL","schema":{"type":"string","description":"标题。"}},
         {"name":"subtitle","nullability":"NULLABLE","schema":{"type":"string","description":"副标题。"}},
         {"name":"imageUrl","nullability":"NON_NULL","schema":{"type":"string","description":"图片地址。"}},
         {"name":"linkUrl","nullability":"NULLABLE","schema":{"type":"string","description":"跳转地址。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}},
         {"name":"createTime","nullability":"NULLABLE","schema":{"type":"string","description":"创建时间。"}},
         {"name":"updateTime","nullability":"NULLABLE","schema":{"type":"string","description":"更新时间。"}}
       ]$json$::jsonb, '首页轮播公开输出。'),
      (-202608210053012, 'partnerOutput', '合作伙伴输出', 'site.addzero.biz.site.home', 'PartnerOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"合作伙伴编号。"}},
         {"name":"name","nullability":"NON_NULL","schema":{"type":"string","description":"合作伙伴名称。"}},
         {"name":"logoUrl","nullability":"NON_NULL","schema":{"type":"string","description":"标志地址。"}},
         {"name":"linkUrl","nullability":"NULLABLE","schema":{"type":"string","description":"跳转地址。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}},
         {"name":"createTime","nullability":"NULLABLE","schema":{"type":"string","description":"创建时间。"}},
         {"name":"updateTime","nullability":"NULLABLE","schema":{"type":"string","description":"更新时间。"}}
       ]$json$::jsonb, '合作伙伴公开输出。'),
      (-202608210053013, 'contactLeadInput', '联系咨询输入', 'site.addzero.biz.site.lead', 'ContactLeadInput', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"name","nullability":"NON_NULL","schema":{"type":"string","description":"称呼。"},"validations":[{"code":"notBlank","message":"联系人不能为空","parameters":{}},{"code":"maxLength","message":"联系人长度不能超过64","parameters":{"value":"64"}}],"annotations":[{"qualifiedName":"io.ktor.openapi.JsonSchema.Description","arguments":[{"kind":"STRING","value":"称呼。"}]},{"qualifiedName":"io.ktor.openapi.JsonSchema.MaxLength","arguments":[{"kind":"INTEGER","value":"64"}]}]},
         {"name":"phone","nullability":"NON_NULL","schema":{"type":"string","description":"手机号。"},"validations":[{"code":"notBlank","message":"手机号不能为空","parameters":{}}],"annotations":[{"qualifiedName":"io.ktor.openapi.JsonSchema.Description","arguments":[{"kind":"STRING","value":"手机号。"}]},{"qualifiedName":"io.ktor.openapi.JsonSchema.Pattern","arguments":[{"kind":"STRING","value":"^1[3-9]\\d{9}$"}]}]},
         {"name":"message","nullability":"NON_NULL","schema":{"type":"string","description":"咨询内容。"},"validations":[{"code":"notBlank","message":"咨询内容不能为空","parameters":{}},{"code":"maxLength","message":"咨询内容长度不能超过4000","parameters":{"value":"4000"}}],"annotations":[{"qualifiedName":"io.ktor.openapi.JsonSchema.Description","arguments":[{"kind":"STRING","value":"咨询内容。"}]},{"qualifiedName":"io.ktor.openapi.JsonSchema.MinLength","arguments":[{"kind":"INTEGER","value":"1"}]},{"qualifiedName":"io.ktor.openapi.JsonSchema.MaxLength","arguments":[{"kind":"INTEGER","value":"4000"}]}]}
       ]$json$::jsonb, '联系咨询表单输入。'),
      (-202608210053014, 'demoBookingInput', '演示预约输入', 'site.addzero.biz.site.lead', 'DemoBookingInput', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"name","nullability":"NON_NULL","schema":{"type":"string","description":"联系人。"}},
         {"name":"company","nullability":"NON_NULL","schema":{"type":"string","description":"公司。"}},
         {"name":"phone","nullability":"NON_NULL","schema":{"type":"string","description":"手机号。"}},
         {"name":"email","nullability":"NULLABLE","schema":{"type":"string","description":"联系邮箱。"}},
         {"name":"preferredDate","nullability":"NULLABLE","schema":{"type":"string","description":"预约日期。"}},
         {"name":"preferredWindow","nullability":"NULLABLE","schema":{"type":"string","description":"期望时间段。"}},
         {"name":"topic","nullability":"NULLABLE","schema":{"type":"string","description":"演示主题。"}},
         {"name":"message","nullability":"NULLABLE","schema":{"type":"string","description":"补充说明。"}},
         {"name":"source","nullability":"NULLABLE","schema":{"type":"string","description":"线索来源。"}}
       ]$json$::jsonb, '演示预约表单输入。'),
      (-202608210053015, 'leadSubmitOutput', '线索提交输出', 'site.addzero.biz.site.lead', 'LeadSubmitOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"线索编号。"}},
         {"name":"createTime","nullability":"NON_NULL","schema":{"type":"string","description":"提交时间。"}}
       ]$json$::jsonb, '线索提交结果。'),
      (-202608210053016, 'jobListOutput', '招聘职位列表输出', 'site.addzero.biz.site.recruitment', 'JobListOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"职位编号。"}},
         {"name":"title","nullability":"NON_NULL","schema":{"type":"string","description":"职位名称。"}},
         {"name":"department","nullability":"NULLABLE","schema":{"type":"string","description":"所属部门。"}},
         {"name":"location","nullability":"NULLABLE","schema":{"type":"string","description":"工作地点。"}},
         {"name":"education","nullability":"NULLABLE","schema":{"type":"string","description":"学历要求。"}},
         {"name":"employmentType","nullability":"NULLABLE","schema":{"type":"string","description":"用工类型。"}},
         {"name":"summary","nullability":"NULLABLE","schema":{"type":"string","description":"职位摘要。"}},
         {"name":"responsibilities","nullability":"NULLABLE","schema":{"type":"string","description":"岗位职责。"}},
         {"name":"requirements","nullability":"NULLABLE","schema":{"type":"string","description":"任职要求。"}},
         {"name":"preferred","nullability":"NULLABLE","schema":{"type":"string","description":"优先条件。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}}
       ]$json$::jsonb, '招聘职位列表输出。'),
      (-202608210053017, 'jobDetailOutput', '招聘职位详情输出', 'site.addzero.biz.site.recruitment', 'JobDetailOutput', 'OUTPUT', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"职位编号。"}},
         {"name":"title","nullability":"NON_NULL","schema":{"type":"string","description":"职位名称。"}},
         {"name":"department","nullability":"NULLABLE","schema":{"type":"string","description":"所属部门。"}},
         {"name":"location","nullability":"NULLABLE","schema":{"type":"string","description":"工作地点。"}},
         {"name":"education","nullability":"NULLABLE","schema":{"type":"string","description":"学历要求。"}},
         {"name":"employmentType","nullability":"NULLABLE","schema":{"type":"string","description":"用工类型。"}},
         {"name":"summary","nullability":"NULLABLE","schema":{"type":"string","description":"职位摘要。"}},
         {"name":"responsibilities","nullability":"NULLABLE","schema":{"type":"string","description":"岗位职责。"}},
         {"name":"requirements","nullability":"NULLABLE","schema":{"type":"string","description":"任职要求。"}},
         {"name":"preferred","nullability":"NULLABLE","schema":{"type":"string","description":"优先条件。"}},
         {"name":"detailHtml","nullability":"NULLABLE","schema":{"type":"string","description":"职位详情 HTML。"}},
         {"name":"sortOrder","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"展示顺序。"}},
         {"name":"enabled","nullability":"NON_NULL","schema":{"type":"boolean","description":"是否启用。"}},
         {"name":"createTime","nullability":"NULLABLE","schema":{"type":"string","description":"创建时间。"}},
         {"name":"updateTime","nullability":"NULLABLE","schema":{"type":"string","description":"更新时间。"}}
       ]$json$::jsonb, '招聘职位详情输出。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, dto_data.package_name, dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
    ':lib:biz:offcial', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-21 00:50:00', TIMESTAMP '2026-08-21 00:50:00'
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

WITH contract_data(id, contract_code, name, package_name, class_name, path, description, operations) AS (
    VALUES
      (-202608210054001, 'aboutQueries', '关于我们查询服务', 'site.addzero.biz.site.about', 'AboutService', '/site/about-domain', '公司发展历程和资质证书查询。',
       $json$[
         {"operationCode":"history","name":"查询发展历程","path":"/site/about-domain/history","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"dtoCode":"historyOutput"}}}}},
         {"operationCode":"certificates","name":"查询资质证书","path":"/site/about-domain/certificates","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"dtoCode":"certificateOutput"}}}}}
       ]$json$::jsonb),
      (-202608210054002, 'contentQueries', '富文本内容查询服务', 'site.addzero.biz.site.content', 'ContentService', '/site/content-domain', '产品和解决方案公开查询。',
       $json$[
         {"operationCode":"list","name":"分页查询富文本内容","path":"/site/content-domain/list","method":"GET","implementation":"SERVICE_ONLY","parameters":[
           {"name":"kind","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.site.content.RichContentKind","arguments":[],"nullable":false}}},
           {"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}},
           {"name":"category","location":"QUERY","required":false,"schema":{"type":"string"}},
           {"name":"page","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}},
           {"name":"pageSize","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}}
         ],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.site.content.generated.dto.RichContentListOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"get","name":"查询富文本内容详情","path":"/site/content-domain/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[
           {"name":"kind","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.site.content.RichContentKind","arguments":[],"nullable":false}}},
           {"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},
           {"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}}
         ],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"richContentDetailOutput"}}}}
       ]$json$::jsonb),
      (-202608210054003, 'dashboardQuery', '内容看板查询服务', 'site.addzero.biz.site.dashboard', 'DashboardService', '/site/dashboard-domain', '内容管理看板统计。',
       $json$[
         {"operationCode":"get","name":"查询内容看板","path":"/site/dashboard-domain/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"dashboardOutput"}}}}
       ]$json$::jsonb),
      (-202608210054004, 'homeQueries', '首页内容查询服务', 'site.addzero.biz.site.home', 'HomeService', '/site/home-domain', '首页轮播和合作伙伴查询。',
       $json$[
         {"operationCode":"banners","name":"查询首页轮播","path":"/site/home-domain/banners","method":"GET","implementation":"SERVICE_ONLY","parameters":[],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"dtoCode":"bannerOutput"}}}}},
         {"operationCode":"partners","name":"查询合作伙伴","path":"/site/home-domain/partners","method":"GET","implementation":"SERVICE_ONLY","parameters":[],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"dtoCode":"partnerOutput"}}}}}
       ]$json$::jsonb),
      (-202608210054005, 'leadSubmission', '客户线索提交服务', 'site.addzero.biz.site.lead', 'LeadSubmissionService', '/site/lead-domain', '联系咨询和演示预约提交。',
       $json$[
         {"operationCode":"submitContact","name":"提交联系咨询","path":"/site/lead-domain/contact","method":"POST","implementation":"SERVICE_ONLY","parameters":[
           {"name":"request","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"contactLeadInput"}}},
           {"name":"ip","location":"QUERY","required":false,"schema":{"type":"string"}},
           {"name":"userAgent","location":"QUERY","required":false,"schema":{"type":"string"}}
         ],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"leadSubmitOutput"}}}},
         {"operationCode":"submitDemo","name":"提交演示预约","path":"/site/lead-domain/demo","method":"POST","implementation":"SERVICE_ONLY","parameters":[
           {"name":"request","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"demoBookingInput"}}},
           {"name":"ip","location":"QUERY","required":false,"schema":{"type":"string"}},
           {"name":"userAgent","location":"QUERY","required":false,"schema":{"type":"string"}}
         ],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"leadSubmitOutput"}}}}
       ]$json$::jsonb),
      (-202608210054006, 'recruitmentQueries', '招聘职位查询服务', 'site.addzero.biz.site.recruitment', 'RecruitmentService', '/site/recruitment-domain', '招聘职位列表和详情查询。',
       $json$[
         {"operationCode":"jobs","name":"分页查询招聘职位","path":"/site/recruitment-domain/jobs","method":"GET","implementation":"SERVICE_ONLY","parameters":[
           {"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}},
           {"name":"page","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}},
           {"name":"pageSize","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}}
         ],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.site.recruitment.generated.dto.JobListOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"get","name":"查询招聘职位详情","path":"/site/recruitment-domain/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[
           {"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},
           {"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}}
         ],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"jobDetailOutput"}}}}
       ]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT
    contract_data.id, contract_data.contract_code, contract_data.name, contract_data.package_name,
    contract_data.class_name, contract_data.path, ':lib:biz:offcial', 1, 1,
    contract_data.description, contract_data.operations,
    TIMESTAMP '2026-08-21 00:50:00', TIMESTAMP '2026-08-21 00:50:00'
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

WITH additions(package_name, model_codes, dto_codes, contract_codes) AS (
    VALUES
      ('site.addzero.biz.site.common', ARRAY['siteRecord', 'softDeletableSiteRecord'], ARRAY[]::text[], ARRAY[]::text[]),
      ('site.addzero.biz.site.content', ARRAY['richContent'], ARRAY['richContentListOutput', 'richContentDetailOutput'], ARRAY['contentQueries']),
      ('site.addzero.biz.site.about', ARRAY[]::text[], ARRAY['historyOutput', 'certificateOutput'], ARRAY['aboutQueries']),
      ('site.addzero.biz.site.dashboard', ARRAY[]::text[], ARRAY['dashboardOutput', 'dashboardModuleOutput', 'dashboardCountsOutput', 'contentCountOutput', 'newsCountOutput', 'newsCategoryCount'], ARRAY['dashboardQuery']),
      ('site.addzero.biz.site.home', ARRAY[]::text[], ARRAY['bannerOutput', 'partnerOutput'], ARRAY['homeQueries']),
      ('site.addzero.biz.site.lead', ARRAY[]::text[], ARRAY['contactLeadInput', 'demoBookingInput', 'leadSubmitOutput'], ARRAY['leadSubmission']),
      ('site.addzero.biz.site.recruitment', ARRAY[]::text[], ARRAY['jobListOutput', 'jobDetailOutput'], ARRAY['recruitmentQueries'])
), updated AS (
    SELECT
        application.application_id,
        jsonb_agg(
            CASE
                WHEN additions.package_name IS NULL THEN feature.value
                ELSE feature.value || jsonb_build_object(
                    'modelCodes', COALESCE((
                        SELECT jsonb_agg(code ORDER BY code)
                        FROM (
                            SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'modelCodes', '[]'::jsonb)) AS code
                            UNION SELECT unnest(additions.model_codes)
                        ) codes
                    ), '[]'::jsonb),
                    'dtoCodes', COALESCE((
                        SELECT jsonb_agg(code ORDER BY code)
                        FROM (
                            SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                            UNION SELECT unnest(additions.dto_codes)
                        ) codes
                    ), '[]'::jsonb),
                    'contractCodes', COALESCE((
                        SELECT jsonb_agg(code ORDER BY code)
                        FROM (
                            SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                            UNION SELECT unnest(additions.contract_codes)
                        ) codes
                    ), '[]'::jsonb)
                )
            END
            ORDER BY feature.ordinality
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb))
        WITH ORDINALITY AS feature(value, ordinality)
    LEFT JOIN additions
        ON additions.package_name = feature.value ->> 'packageName'
       AND feature.value ->> 'targetModule' = ':lib:biz:offcial'
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', updated.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 00:50:00'
FROM updated
WHERE updated.application_id = application.application_id;
