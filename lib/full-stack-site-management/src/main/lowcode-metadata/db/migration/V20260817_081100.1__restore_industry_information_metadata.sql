INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, dto_definitions, route_config, remark
)
VALUES (
    -2026081512001,
    TIMESTAMP '2026-08-15 12:00:00',
    TIMESTAMP '2026-08-15 12:00:00',
    'siteIndustryInformation',
    '行业动态',
    'site.addzero.biz.site.information',
    'SiteIndustryInformation',
    'cms_industry_information',
    'ENTITY',
    1,
    1,
    ':lib:biz:offcial',
    $json$ {
      "baseMode":"INHERITED",
      "superTypes":["site.addzero.biz.site.common.SoftDeletableSiteRecord"],
      "inheritedProperties":[
        {"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true,"description":"主键"},
        {"name":"createTime","kotlinType":"java.time.LocalDateTime","dbColumn":"create_time","required":true,"id":false,"description":"创建时间"},
        {"name":"updateTime","kotlinType":"java.time.LocalDateTime","dbColumn":"update_time","required":false,"id":false,"description":"更新时间"},
        {"name":"updater","kotlinType":"Long","dbColumn":"updater","required":false,"id":false,"description":"更新人"},
        {"name":"creator","kotlinType":"Long","dbColumn":"creator","required":false,"id":false,"description":"创建人"},
        {"name":"deletedAt","kotlinType":"java.time.LocalDateTime","dbColumn":"deleted_at","required":false,"id":false,"description":"软删除时间"}
      ],
      "microServiceName":null
    }$json$::JSONB,
    $json$ [
      {
        "dtoCode":"informationFeaturedView",
        "className":"InformationFeaturedView",
        "kind":"VIEW",
        "fields":[
          {"name":"id","sourcePath":"id","nullability":"INHERIT"},
          {"name":"title","sourcePath":"title","nullability":"INHERIT"},
          {"name":"summary","sourcePath":"summary","nullability":"INHERIT"},
          {"name":"coverUrl","sourcePath":"coverFile.url","nullability":"INHERIT"},
          {"name":"publishedAt","sourcePath":"publishedAt","nullability":"INHERIT"}
        ]
      },
      {
        "dtoCode":"informationListView",
        "className":"InformationListView",
        "kind":"VIEW",
        "fields":[
          {"name":"id","sourcePath":"id","nullability":"INHERIT"},
          {"name":"title","sourcePath":"title","nullability":"INHERIT"},
          {"name":"category","sourcePath":"category","nullability":"INHERIT"},
          {"name":"summary","sourcePath":"summary","nullability":"INHERIT"},
          {"name":"publishedAt","sourcePath":"publishedAt","nullability":"INHERIT"}
        ]
      },
      {
        "dtoCode":"informationDetailView",
        "className":"InformationDetailView",
        "kind":"VIEW",
        "fields":[
          {"name":"id","sourcePath":"id","nullability":"INHERIT"},
          {"name":"title","sourcePath":"title","nullability":"INHERIT"},
          {"name":"category","sourcePath":"category","nullability":"INHERIT"},
          {"name":"summary","sourcePath":"summary","nullability":"INHERIT"},
          {"name":"coverUrl","sourcePath":"coverFile.url","nullability":"INHERIT"},
          {"name":"author","sourcePath":"author","nullability":"INHERIT"},
          {"name":"sourceName","sourcePath":"sourceName","nullability":"INHERIT"},
          {"name":"sourceUrl","sourcePath":"sourceUrl","nullability":"INHERIT"},
          {"name":"publishedAt","sourcePath":"publishedAt","nullability":"INHERIT"},
          {"name":"contentHtml","sourcePath":"contentHtml","nullability":"INHERIT"}
        ]
      },
      {
        "dtoCode":"informationRequest",
        "className":"InformationRequest",
        "kind":"INPUT",
        "fields":[
          {"name":"title","sourcePath":"title","nullability":"INHERIT"},
          {"name":"category","sourcePath":"category","nullability":"INHERIT"},
          {"name":"summary","sourcePath":"summary","nullability":"INHERIT"},
          {"name":"coverFileId","sourcePath":"coverFileId","nullability":"INHERIT"},
          {"name":"author","sourcePath":"author","nullability":"INHERIT"},
          {"name":"sourceName","sourcePath":"sourceName","nullability":"INHERIT"},
          {"name":"sourceUrl","sourcePath":"sourceUrl","nullability":"INHERIT"},
          {"name":"publishedAt","sourcePath":"publishedAt","nullability":"INHERIT"},
          {"name":"contentHtml","sourcePath":"contentHtml","nullability":"INHERIT"},
          {"name":"featured","sourcePath":"featured","nullability":"NULLABLE"},
          {"name":"featuredOrder","sourcePath":"featuredOrder","nullability":"NULLABLE"},
          {"name":"status","sourcePath":"status","nullability":"NULLABLE"},
          {"name":"sortOrder","sourcePath":"sortOrder","nullability":"NULLABLE"},
          {"name":"enabled","sourcePath":"enabled","nullability":"NULLABLE"}
        ]
      }
    ]$json$::JSONB,
    NULL,
    '实体、DTO、CRUD 路由和公开契约均由版本化低代码元数据生成。'
)
ON CONFLICT (model_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    table_name = EXCLUDED.table_name,
    model_type = EXCLUDED.model_type,
    status = EXCLUDED.status,
    version = lowcode_model.version + 1,
    target_module = EXCLUDED.target_module,
    entity_config = EXCLUDED.entity_config,
    dto_definitions = EXCLUDED.dto_definitions,
    route_config = EXCLUDED.route_config,
    remark = EXCLUDED.remark;

WITH field_data(order_no, field_code, label, kotlin_type, db_column, required, form_control, max_length) AS (
    VALUES
      (1, 'title', '动态标题', 'String', 'title', TRUE, 'input', 180),
      (2, 'category', '行业分类', 'String', 'category', FALSE, 'input', 64),
      (3, 'summary', '动态摘要', 'String', 'summary', FALSE, 'textarea', 512),
      (4, 'author', '作者', 'String', 'author', FALSE, 'input', 64),
      (5, 'sourceName', '来源名称', 'String', 'source_name', FALSE, 'input', 128),
      (6, 'sourceUrl', '原文地址', 'String', 'source_url', FALSE, 'input', 512),
      (7, 'publishedAt', '发布时间', 'java.time.LocalDateTime', 'published_at', FALSE, 'datetime', NULL),
      (8, 'contentHtml', '动态正文', 'String', 'content_html', FALSE, 'textarea', NULL),
      (9, 'featured', '是否推荐', 'Boolean', 'featured', TRUE, 'switch', NULL),
      (10, 'featuredOrder', '推荐顺序', 'Int', 'featured_order', TRUE, 'number', NULL),
      (11, 'status', '发布状态', 'String', 'status', TRUE, 'input', 16),
      (12, 'sortOrder', '展示顺序', 'Int', 'sort_order', TRUE, 'number', NULL),
      (13, 'enabled', '是否启用', 'Boolean', 'enabled', TRUE, 'switch', NULL)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, remark, serialized, max_length
)
SELECT
    -2026081512100 - field_data.order_no,
    TIMESTAMP '2026-08-15 12:00:00',
    TIMESTAMP '2026-08-15 12:00:00',
    model.id,
    field_data.order_no,
    field_data.field_code,
    field_data.label,
    field_data.kotlin_type,
    field_data.db_column,
    field_data.required,
    TRUE,
    TRUE,
    field_data.form_control,
    CASE field_data.field_code WHEN 'status' THEN 'PUBLISHED 或 DRAFT' ELSE NULL END,
    FALSE,
    field_data.max_length
FROM field_data
JOIN lowcode_model model ON model.model_code = 'siteIndustryInformation'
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
    remark = EXCLUDED.remark,
    serialized = EXCLUDED.serialized,
    max_length = EXCLUDED.max_length;

INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, required, list_visible, form_visible
)
SELECT
    -2026081512201,
    TIMESTAMP '2026-08-15 12:00:00',
    TIMESTAMP '2026-08-15 12:00:00',
    source.id,
    20,
    'coverFile',
    '封面文件',
    'MANY_TO_ONE',
    target.id,
    'cover_file_id',
    FALSE,
    TRUE,
    TRUE
FROM lowcode_model source
JOIN lowcode_model target ON target.model_code = 'storedFile'
WHERE source.model_code = 'siteIndustryInformation'
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible;

INSERT INTO lowcode_route_binding (
    id, create_time, update_time, route_code, target_module, status, version, route_config
)
VALUES (
    -2026081512301,
    TIMESTAMP '2026-08-15 12:00:00',
    TIMESTAMP '2026-08-15 12:00:00',
    'site.addzero.biz.site.information.generated.SiteIndustryInformation',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {
      "packageName":"site.addzero.biz.site.information",
      "qualifiedName":"site.addzero.biz.site.information.generated.SiteIndustryInformation",
      "className":"SiteIndustryInformation",
      "description":"行业动态。",
      "path":"/site/information",
      "aliasPaths":[],
      "permissionPrefix":"site:information",
      "authenticated":false,
      "fetchPaths":["coverFile.id","coverFile.url","coverFile.name","coverFile.type"],
      "excludePaths":["deletedAt"],
      "enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],
      "tree":null,
      "excel":null,
      "properties":[],
      "queryFields":[
        {"propertyName":"title","parameterName":"title","operator":"LIKE","type":"string","format":null,"description":"动态标题。"},
        {"propertyName":"category","parameterName":"category","operator":"EQ","type":"string","format":null,"description":"行业分类。"},
        {"propertyName":"status","parameterName":"status","operator":"EQ","type":"string","format":null,"description":"发布状态。"},
        {"propertyName":"featured","parameterName":"featured","operator":"EQ","type":"boolean","format":null,"description":"是否推荐。"},
        {"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}
      ],
      "customOperations":[]
    }$json$::JSONB
)
ON CONFLICT (route_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = lowcode_route_binding.version + 1,
    route_config = EXCLUDED.route_config;

INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module, status, version,
    description, operations, create_time, update_time
)
VALUES (
    -2026081512401,
    'publicIndustryInformation',
    '公开行业动态服务',
    'site.addzero.biz.site.information.contract',
    'PublicInformationService',
    '/api/public/information',
    ':lib:biz:offcial',
    1,
    1,
    '面向公开站点的行业动态查询契约。',
    $json$ [
      {
        "operationCode":"listPublicInformation",
        "name":"分页查询行业动态",
        "path":"/api/public/information",
        "method":"GET",
        "transport":"HTTP",
        "authenticated":false,
        "permission":null,
        "parameters":[
          {"name":"category","location":"QUERY","required":false,"schema":{"type":"string"}},
          {"name":"page","location":"QUERY","required":false,"schema":{"type":"integer","format":"int32"}},
          {"name":"pageSize","location":"QUERY","required":false,"schema":{"type":"integer","format":"int32"}}
        ],
        "requestBody":null,
        "responseBody":{"contentType":"application/json","required":true,"schema":{
          "type":"object",
          "properties":{
            "total":{"type":"integer","format":"int64"},
            "list":{"type":"array","items":{"typeRef":{"modelCode":"siteIndustryInformation","dtoCode":"informationListView"}}}
          },
          "required":["total","list"]
        }},
        "responseEnvelope":true
      },
      {
        "operationCode":"listFeaturedInformation",
        "name":"查询推荐行业动态",
        "path":"/api/public/information/featured",
        "method":"GET",
        "transport":"HTTP",
        "authenticated":false,
        "permission":null,
        "parameters":[
          {"name":"limit","location":"QUERY","required":false,"schema":{"type":"integer","format":"int32"}}
        ],
        "requestBody":null,
        "responseBody":{"contentType":"application/json","required":true,"schema":{
          "type":"object",
          "properties":{
            "list":{"type":"array","items":{"typeRef":{"modelCode":"siteIndustryInformation","dtoCode":"informationFeaturedView"}}}
          },
          "required":["list"]
        }},
        "responseEnvelope":true
      },
      {
        "operationCode":"getPublicInformation",
        "name":"查询行业动态详情",
        "path":"/api/public/information/{id}",
        "method":"GET",
        "transport":"HTTP",
        "authenticated":false,
        "permission":null,
        "parameters":[
          {"name":"id","location":"PATH","required":true,"schema":{"type":"integer","format":"int64"}}
        ],
        "requestBody":null,
        "responseBody":{"contentType":"application/json","required":true,"schema":{
          "typeRef":{"modelCode":"siteIndustryInformation","dtoCode":"informationDetailView"}
        }},
        "responseEnvelope":true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-15 12:00:00',
    TIMESTAMP '2026-08-15 12:00:00'
)
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = lowcode_api_contract.version + 1,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations,
    update_time = EXCLUDED.update_time;

WITH desired_feature(feature) AS (
    VALUES (
        $json$ {
          "featureCode":"hang_ye_dong_tai",
          "name":"行业动态",
          "description":"行业动态发布、推荐和公开查询。",
          "packageName":"site.addzero.biz.site.information",
          "targetModule":":lib:biz:offcial",
          "modelCodes":["siteIndustryInformation"],
          "contractCodes":["publicIndustryInformation"]
        }$json$::JSONB
    )
), merged_features AS (
    SELECT
        application.id,
        jsonb_agg(merged.feature ORDER BY merged.feature ->> 'featureCode') AS features
    FROM application_definition application
    CROSS JOIN desired_feature desired
    CROSS JOIN LATERAL (
        SELECT existing.feature
        FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::JSONB)) AS existing(feature)
        WHERE existing.feature ->> 'featureCode' <> desired.feature ->> 'featureCode'

        UNION ALL

        SELECT COALESCE(
            (
                SELECT existing.feature
                FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::JSONB)) AS existing(feature)
                WHERE existing.feature ->> 'featureCode' = desired.feature ->> 'featureCode'
                LIMIT 1
            ),
            '{}'::JSONB
        ) || desired.feature
    ) AS merged(feature)
    WHERE application.application_id = 'offcial-app'
    GROUP BY application.id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', merged_features.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-17 08:11:00'
FROM merged_features
WHERE application.id = merged_features.id;
