INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700004,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:11:10",
        "display_name": "内容站点",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700004,
        "spec": {
            "kind": "BUSINESS",
            "dataScope": {
            },
            "description": "站点内容、线索和招聘管理。",
            "scanPackage": "site.addzero.biz.site",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero.biz.site",
            "schemaVersion": 3,
            "runtimeDependencies": [
            ],
            "applicationSelectable": true,
            "supportedIdentityModes": [
                "EXTERNAL_JWT",
                "LOCAL"
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_feature
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_feature, $code_studio_baseline$
[
    {
        "id": -202608221200046,
        "name": "招聘",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "招聘职位维护。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "recruitment"
    },
    {
        "id": -202608221200045,
        "name": "新闻",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "新闻发布、查询和管理。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "news"
    },
    {
        "id": -202608221200044,
        "name": "登录",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "官网登录校验。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "login"
    },
    {
        "id": -202608221200043,
        "name": "客户线索",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "联系咨询和产品演示预约。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "lead"
    },
    {
        "id": -202608221200042,
        "name": "行业动态",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "行业动态发布、推荐和公开查询。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "information"
    },
    {
        "id": -202608221200041,
        "name": "首页内容",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "首页轮播图和合作伙伴。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "home"
    },
    {
        "id": -202608221200040,
        "name": "管理看板",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "汇总内容、线索和招聘数据。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "dashboard"
    },
    {
        "id": -202608221200039,
        "name": "产品与方案",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "产品和解决方案内容。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "content"
    },
    {
        "id": -202608221200038,
        "name": "站点配置",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "站点公共配置。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "config"
    },
    {
        "id": -202608221200037,
        "name": "公共持久化模型",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "多个功能共用的持久化基础模型和路由辅助能力。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "common"
    },
    {
        "id": -202608221200036,
        "name": "关于我们",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700004,
        "create_time": "2026-08-22T12:00:00",
        "description": "公司简介、发展历程和资质证书。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "about"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -202608210050003,
        "name": "站点富文本内容",
        "remark": "产品和解决方案共用的富文本内容字段。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "RichContent",
        "feature_id": -202608221200039,
        "model_code": "richContent",
        "model_type": "MAPPED_SUPERCLASS",
        "table_name": "rich_content",
        "create_time": "2026-08-21T00:50:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081512001,
        "name": "行业动态",
        "remark": "实体、DTO、CRUD 路由和公开契约均由版本化低代码元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 7,
        "class_name": "SiteIndustryInformation",
        "feature_id": -202608221200042,
        "model_code": "siteIndustryInformation",
        "model_type": "ENTITY",
        "table_name": "cms_industry_information",
        "create_time": "2026-08-15T12:00:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": {
            "path": "/site/information",
            "tree": null,
            "excel": null,
            "className": "SiteIndustryInformation",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "coverFile.id",
                "coverFile.url",
                "coverFile.name",
                "coverFile.type"
            ],
            "properties": [
            ],
            "description": "行业动态。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "动态标题。",
                    "propertyName": "title",
                    "parameterName": "title"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "行业分类。",
                    "propertyName": "category",
                    "parameterName": "category"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "发布状态。",
                    "propertyName": "status",
                    "parameterName": "status"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否推荐。",
                    "propertyName": "featured",
                    "parameterName": "featured"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "customOperations": [
            ],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "inheritanceRoot": null,
            "microServiceName": null,
            "formulaProperties": [
            ],
            "inheritanceSubtype": null,
            "inheritedProperties": [
            ],
            "sourceQualifiedName": null,
            "transientProperties": [
            ]
        }
    },
    {
        "id": -2026081312311,
        "name": "官网配置",
        "remark": "由版本化元数据生成官网单例配置实体。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "SiteConfig",
        "feature_id": -202608221200038,
        "model_code": "siteConfig",
        "model_type": "ENTITY",
        "table_name": "cms_site_config",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312310,
        "name": "产品演示预约",
        "remark": "由版本化元数据生成产品演示预约实体与后台处理接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "DemoBooking",
        "feature_id": -202608221200043,
        "model_code": "demoBooking",
        "model_type": "ENTITY",
        "table_name": "biz_demo_booking",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312309,
        "name": "联系咨询线索",
        "remark": "由版本化元数据生成联系咨询线索实体与后台处理接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "ContactLead",
        "feature_id": -202608221200043,
        "model_code": "contactLead",
        "model_type": "ENTITY",
        "table_name": "biz_contact_lead",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312308,
        "name": "招聘职位",
        "remark": "由版本化元数据生成招聘职位实体与后台查询接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "SiteJob",
        "feature_id": -202608221200046,
        "model_code": "siteJob",
        "model_type": "ENTITY",
        "table_name": "biz_job",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312307,
        "name": "官网解决方案",
        "remark": "由版本化元数据生成官网解决方案实体与后台查询接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "SiteSolution",
        "feature_id": -202608221200039,
        "model_code": "siteSolution",
        "model_type": "ENTITY",
        "table_name": "cms_solution",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "sourceMode": "GENERATED",
            "superTypes": [
                "site.addzero.biz.site.content.generated.entity.RichContent"
            ],
            "microServiceName": null,
            "inheritedProperties": [
                {
                    "id": true,
                    "name": "id",
                    "dbColumn": "id",
                    "required": true,
                    "kotlinType": "Long",
                    "description": "主键"
                },
                {
                    "id": false,
                    "name": "createTime",
                    "dbColumn": "create_time",
                    "required": true,
                    "kotlinType": "java.time.LocalDateTime",
                    "description": "创建时间"
                },
                {
                    "id": false,
                    "name": "updateTime",
                    "dbColumn": "update_time",
                    "required": false,
                    "kotlinType": "java.time.LocalDateTime",
                    "description": "更新时间"
                },
                {
                    "id": false,
                    "name": "updater",
                    "dbColumn": "updater",
                    "required": false,
                    "kotlinType": "Long",
                    "description": "更新人"
                },
                {
                    "id": false,
                    "name": "creator",
                    "dbColumn": "creator",
                    "required": false,
                    "kotlinType": "Long",
                    "description": "创建人"
                },
                {
                    "id": false,
                    "name": "deletedTime",
                    "dbColumn": "deleted_time",
                    "required": false,
                    "kotlinType": "java.time.LocalDateTime",
                    "description": "删除时间"
                },
                {
                    "id": false,
                    "name": "name",
                    "dbColumn": "name",
                    "required": true,
                    "maxLength": 128,
                    "kotlinType": "String",
                    "description": "内容名称"
                },
                {
                    "id": false,
                    "name": "category",
                    "dbColumn": "category",
                    "required": false,
                    "maxLength": 64,
                    "kotlinType": "String",
                    "description": "内容分类"
                },
                {
                    "id": false,
                    "name": "summary",
                    "dbColumn": "summary",
                    "required": false,
                    "maxLength": 512,
                    "kotlinType": "String",
                    "description": "内容摘要"
                },
                {
                    "id": false,
                    "name": "coverFileId",
                    "dbColumn": "cover_file_id",
                    "required": false,
                    "kotlinType": "Long",
                    "description": "封面文件主键"
                },
                {
                    "id": false,
                    "name": "detailHtml",
                    "dbColumn": "detail_html",
                    "required": false,
                    "kotlinType": "String",
                    "description": "HTML 格式的详情正文"
                },
                {
                    "id": false,
                    "name": "sortOrder",
                    "dbColumn": "sort_order",
                    "required": true,
                    "kotlinType": "Int",
                    "description": "展示顺序，数值越小越靠前"
                },
                {
                    "id": false,
                    "name": "enabled",
                    "dbColumn": "enabled",
                    "required": true,
                    "kotlinType": "Boolean",
                    "description": "是否启用"
                }
            ]
        }
    },
    {
        "id": -2026081312306,
        "name": "官网产品",
        "remark": "由版本化元数据生成官网产品实体与后台查询接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "SiteProduct",
        "feature_id": -202608221200039,
        "model_code": "siteProduct",
        "model_type": "ENTITY",
        "table_name": "cms_product",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "sourceMode": "GENERATED",
            "superTypes": [
                "site.addzero.biz.site.content.generated.entity.RichContent"
            ],
            "microServiceName": null,
            "inheritedProperties": [
                {
                    "id": true,
                    "name": "id",
                    "dbColumn": "id",
                    "required": true,
                    "kotlinType": "Long",
                    "description": "主键"
                },
                {
                    "id": false,
                    "name": "createTime",
                    "dbColumn": "create_time",
                    "required": true,
                    "kotlinType": "java.time.LocalDateTime",
                    "description": "创建时间"
                },
                {
                    "id": false,
                    "name": "updateTime",
                    "dbColumn": "update_time",
                    "required": false,
                    "kotlinType": "java.time.LocalDateTime",
                    "description": "更新时间"
                },
                {
                    "id": false,
                    "name": "updater",
                    "dbColumn": "updater",
                    "required": false,
                    "kotlinType": "Long",
                    "description": "更新人"
                },
                {
                    "id": false,
                    "name": "creator",
                    "dbColumn": "creator",
                    "required": false,
                    "kotlinType": "Long",
                    "description": "创建人"
                },
                {
                    "id": false,
                    "name": "deletedTime",
                    "dbColumn": "deleted_time",
                    "required": false,
                    "kotlinType": "java.time.LocalDateTime",
                    "description": "删除时间"
                },
                {
                    "id": false,
                    "name": "name",
                    "dbColumn": "name",
                    "required": true,
                    "maxLength": 128,
                    "kotlinType": "String",
                    "description": "内容名称"
                },
                {
                    "id": false,
                    "name": "category",
                    "dbColumn": "category",
                    "required": false,
                    "maxLength": 64,
                    "kotlinType": "String",
                    "description": "内容分类"
                },
                {
                    "id": false,
                    "name": "summary",
                    "dbColumn": "summary",
                    "required": false,
                    "maxLength": 512,
                    "kotlinType": "String",
                    "description": "内容摘要"
                },
                {
                    "id": false,
                    "name": "coverFileId",
                    "dbColumn": "cover_file_id",
                    "required": false,
                    "kotlinType": "Long",
                    "description": "封面文件主键"
                },
                {
                    "id": false,
                    "name": "detailHtml",
                    "dbColumn": "detail_html",
                    "required": false,
                    "kotlinType": "String",
                    "description": "HTML 格式的详情正文"
                },
                {
                    "id": false,
                    "name": "sortOrder",
                    "dbColumn": "sort_order",
                    "required": true,
                    "kotlinType": "Int",
                    "description": "展示顺序，数值越小越靠前"
                },
                {
                    "id": false,
                    "name": "enabled",
                    "dbColumn": "enabled",
                    "required": true,
                    "kotlinType": "Boolean",
                    "description": "是否启用"
                }
            ]
        }
    },
    {
        "id": -2026081312305,
        "name": "公司资质证书",
        "remark": "由版本化元数据生成公司资质证书实体与后台 CRUD 接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "CompanyCertificate",
        "feature_id": -202608221200036,
        "model_code": "companyCertificate",
        "model_type": "ENTITY",
        "table_name": "cms_certificate",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312304,
        "name": "公司发展历程",
        "remark": "由版本化元数据生成公司发展历程实体与后台 CRUD 接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "CompanyHistory",
        "feature_id": -202608221200036,
        "model_code": "companyHistory",
        "model_type": "ENTITY",
        "table_name": "cms_history",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312303,
        "name": "公司简介",
        "remark": "由版本化元数据生成公司简介实体。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "CompanyProfile",
        "feature_id": -202608221200036,
        "model_code": "companyProfile",
        "model_type": "ENTITY",
        "table_name": "cms_company_profile",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312302,
        "name": "合作伙伴",
        "remark": "由版本化元数据生成合作伙伴实体与后台 CRUD 接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "SitePartner",
        "feature_id": -202608221200041,
        "model_code": "sitePartner",
        "model_type": "ENTITY",
        "table_name": "cms_partner",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081312301,
        "name": "首页轮播图",
        "remark": "由版本化元数据生成首页轮播图实体与后台 CRUD 接口。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "SiteBanner",
        "feature_id": -202608221200041,
        "model_code": "siteBanner",
        "model_type": "ENTITY",
        "table_name": "cms_banner",
        "create_time": "2026-08-13T12:30:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "microServiceName": null,
            "inheritedProperties": [
            ]
        }
    },
    {
        "id": -2026081011001,
        "name": "站点新闻",
        "remark": "完全由元数据生成实体、DTO 与业务接口契约",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 9,
        "class_name": "SiteNews",
        "feature_id": -202608221200045,
        "model_code": "siteNews",
        "model_type": "ENTITY",
        "table_name": "cms_news",
        "create_time": "2026-08-10T11:00:00",
        "update_time": "2026-08-21T15:20:00",
        "route_config": {
            "path": "/site/news",
            "tree": null,
            "excel": null,
            "className": "SiteNews",
            "aliasPaths": [
            ],
            "fetchPaths": [
                "coverFile.id",
                "coverFile.url",
                "coverFile.name",
                "coverFile.type"
            ],
            "properties": [
            ],
            "description": "站点新闻。",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "新闻标题。",
                    "propertyName": "title",
                    "parameterName": "title"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "新闻分类。",
                    "propertyName": "category",
                    "parameterName": "category"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "新闻状态。",
                    "propertyName": "status",
                    "parameterName": "status"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "customOperations": [
            ],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "entity_config": {
            "baseMode": "INHERITED",
            "baseModels": [
                "BASE_ENTITY",
                "DELETED_TIME"
            ],
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "inheritanceRoot": null,
            "microServiceName": null,
            "formulaProperties": [
            ],
            "inheritanceSubtype": null,
            "inheritedProperties": [
            ],
            "sourceQualifiedName": null,
            "transientProperties": [
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_field
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_field, $code_studio_baseline$
[
    {
        "id": -202608210051001,
        "label": "内容名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210050003,
        "order_no": 1,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:50:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:50:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210051002,
        "label": "内容分类",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210050003,
        "order_no": 2,
        "required": false,
        "db_column": "category",
        "dict_code": null,
        "field_code": "category",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:50:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:50:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210051003,
        "label": "内容摘要",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210050003,
        "order_no": 3,
        "required": false,
        "db_column": "summary",
        "dict_code": null,
        "field_code": "summary",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:50:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:50:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210051004,
        "label": "详情 HTML 内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210050003,
        "order_no": 4,
        "required": false,
        "db_column": "detail_html",
        "dict_code": null,
        "field_code": "detailHtml",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:50:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-21T00:50:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210051005,
        "label": "展示顺序",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210050003,
        "order_no": 5,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:50:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-21T00:50:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -202608210051006,
        "label": "是否启用公开展示",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -202608210050003,
        "order_no": 6,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-21T00:50:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-21T00:50:00",
        "enum_storage": null,
        "form_control": "",
        "form_visible": false,
        "list_visible": false,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737635409920,
        "label": "动态标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 1,
        "required": true,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": 180,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.512712",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.512712",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737643798528,
        "label": "行业分类",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 2,
        "required": false,
        "db_column": "category",
        "dict_code": null,
        "field_code": "category",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.514713",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.514713",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737652187136,
        "label": "动态摘要",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 3,
        "required": false,
        "db_column": "summary",
        "dict_code": null,
        "field_code": "summary",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.516713",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.516713",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737660575744,
        "label": "作者",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 4,
        "required": false,
        "db_column": "author",
        "dict_code": null,
        "field_code": "author",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.518715",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.518715",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737664770048,
        "label": "来源名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 5,
        "required": false,
        "db_column": "source_name",
        "dict_code": null,
        "field_code": "sourceName",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.519715",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.519715",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737673158656,
        "label": "原文地址",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 6,
        "required": false,
        "db_column": "source_url",
        "dict_code": null,
        "field_code": "sourceUrl",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.521491",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.521491",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737681547264,
        "label": "发布时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 7,
        "required": false,
        "db_column": "published_at",
        "dict_code": null,
        "field_code": "publishedAt",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.523742",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.523742",
        "enum_storage": null,
        "form_control": "datetime",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737689935872,
        "label": "动态正文",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 8,
        "required": false,
        "db_column": "content_html",
        "dict_code": null,
        "field_code": "contentHtml",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.525735",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:20:46.525735",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026082013019,
        "label": "是否推荐",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 9,
        "required": true,
        "db_column": "featured",
        "dict_code": null,
        "field_code": "featured",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T13:01:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-20T13:01:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026082013020,
        "label": "推荐顺序",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 10,
        "required": true,
        "db_column": "featured_order",
        "dict_code": null,
        "field_code": "featuredOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T13:01:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-20T13:01:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262737698324480,
        "label": "发布状态",
        "remark": "PUBLISHED 或 DRAFT",
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 11,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": 16,
        "serialized": false,
        "create_time": "2026-08-20T10:20:46.52701",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T13:02:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026082013032,
        "label": "展示顺序",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 12,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T13:02:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-20T13:02:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026082013033,
        "label": "是否启用",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 13,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T13:02:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-20T13:02:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313001,
        "label": "站点名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 1,
        "required": false,
        "db_column": "site_name",
        "dict_code": null,
        "field_code": "siteName",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313002,
        "label": "联系电话",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 2,
        "required": false,
        "db_column": "phone",
        "dict_code": null,
        "field_code": "phone",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313003,
        "label": "联系邮箱",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 3,
        "required": false,
        "db_column": "email",
        "dict_code": null,
        "field_code": "email",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313004,
        "label": "联系地址",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 4,
        "required": false,
        "db_column": "address",
        "dict_code": null,
        "field_code": "address",
        "max_length": 255,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313005,
        "label": "ICP备案号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 5,
        "required": false,
        "db_column": "icp_no",
        "dict_code": null,
        "field_code": "icpNo",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313006,
        "label": "公安备案号",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 6,
        "required": false,
        "db_column": "public_security_no",
        "dict_code": null,
        "field_code": "publicSecurityNo",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313007,
        "label": "版权信息",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 7,
        "required": false,
        "db_column": "copyright_text",
        "dict_code": null,
        "field_code": "copyrightText",
        "max_length": 255,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313008,
        "label": "联系人姓名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 1,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313009,
        "label": "公司名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 2,
        "required": true,
        "db_column": "company",
        "dict_code": null,
        "field_code": "company",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313010,
        "label": "联系电话",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 3,
        "required": true,
        "db_column": "phone",
        "dict_code": null,
        "field_code": "phone",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313011,
        "label": "电子邮箱",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 4,
        "required": false,
        "db_column": "email",
        "dict_code": null,
        "field_code": "email",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313012,
        "label": "期望日期",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 5,
        "required": false,
        "db_column": "preferred_date",
        "dict_code": null,
        "field_code": "preferredDate",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "java.time.LocalDate",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "date",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313013,
        "label": "期望时间段",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 6,
        "required": false,
        "db_column": "preferred_window",
        "dict_code": null,
        "field_code": "preferredWindow",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313014,
        "label": "演示主题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 7,
        "required": false,
        "db_column": "topic",
        "dict_code": null,
        "field_code": "topic",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313015,
        "label": "预约说明",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 8,
        "required": false,
        "db_column": "message",
        "dict_code": null,
        "field_code": "message",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313016,
        "label": "预约来源",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 9,
        "required": true,
        "db_column": "source",
        "dict_code": null,
        "field_code": "source",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313017,
        "label": "来源 IP",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 10,
        "required": false,
        "db_column": "ip",
        "dict_code": null,
        "field_code": "ip",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313018,
        "label": "客户端标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 11,
        "required": false,
        "db_column": "user_agent",
        "dict_code": null,
        "field_code": "userAgent",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313019,
        "label": "处理状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 12,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": 16,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313020,
        "label": "处理备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312310,
        "order_no": 13,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313021,
        "label": "联系人姓名",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 1,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313022,
        "label": "公司名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 2,
        "required": false,
        "db_column": "company",
        "dict_code": null,
        "field_code": "company",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-15T11:00:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313023,
        "label": "联系电话",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 3,
        "required": true,
        "db_column": "phone",
        "dict_code": null,
        "field_code": "phone",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313024,
        "label": "电子邮箱",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 4,
        "required": false,
        "db_column": "email",
        "dict_code": null,
        "field_code": "email",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313025,
        "label": "咨询内容",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 5,
        "required": false,
        "db_column": "message",
        "dict_code": null,
        "field_code": "message",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313026,
        "label": "线索来源",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 6,
        "required": true,
        "db_column": "source",
        "dict_code": null,
        "field_code": "source",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313027,
        "label": "来源 IP",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 7,
        "required": false,
        "db_column": "ip",
        "dict_code": null,
        "field_code": "ip",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313028,
        "label": "客户端标识",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 8,
        "required": false,
        "db_column": "user_agent",
        "dict_code": null,
        "field_code": "userAgent",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313029,
        "label": "处理状态",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 9,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": 16,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313030,
        "label": "处理备注",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312309,
        "order_no": 10,
        "required": false,
        "db_column": "remark",
        "dict_code": null,
        "field_code": "remark",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313031,
        "label": "职位名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 1,
        "required": true,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313032,
        "label": "所属部门",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 2,
        "required": false,
        "db_column": "department",
        "dict_code": null,
        "field_code": "department",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313033,
        "label": "工作地点",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 3,
        "required": false,
        "db_column": "location",
        "dict_code": null,
        "field_code": "location",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313034,
        "label": "学历要求",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 4,
        "required": false,
        "db_column": "education",
        "dict_code": null,
        "field_code": "education",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313035,
        "label": "用工类型",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 5,
        "required": false,
        "db_column": "employment_type",
        "dict_code": null,
        "field_code": "employmentType",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313036,
        "label": "职位摘要",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 6,
        "required": false,
        "db_column": "summary",
        "dict_code": null,
        "field_code": "summary",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313037,
        "label": "岗位职责",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 7,
        "required": false,
        "db_column": "responsibilities",
        "dict_code": null,
        "field_code": "responsibilities",
        "max_length": 255,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313038,
        "label": "职位要求",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 8,
        "required": false,
        "db_column": "requirements",
        "dict_code": null,
        "field_code": "requirements",
        "max_length": 255,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313039,
        "label": "加分项",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 9,
        "required": false,
        "db_column": "preferred",
        "dict_code": null,
        "field_code": "preferred",
        "max_length": 255,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313040,
        "label": "职位详情",
        "remark": "HTML 格式的职位详情。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 10,
        "required": false,
        "db_column": "detail_html",
        "dict_code": null,
        "field_code": "detailHtml",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T12:59:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313041,
        "label": "展示顺序",
        "remark": "数值越小越靠前。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 11,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-13T12:59:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313042,
        "label": "是否启用",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312308,
        "order_no": 12,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-13T12:59:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313043,
        "label": "证书名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312305,
        "order_no": 1,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313044,
        "label": "证书说明",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312305,
        "order_no": 2,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313045,
        "label": "展示顺序",
        "remark": "数值越小越靠前。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312305,
        "order_no": 3,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313046,
        "label": "是否启用",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312305,
        "order_no": 4,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313047,
        "label": "年份或阶段",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312304,
        "order_no": 1,
        "required": true,
        "db_column": "year_label",
        "dict_code": null,
        "field_code": "yearLabel",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313048,
        "label": "历程标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312304,
        "order_no": 2,
        "required": false,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313049,
        "label": "历程说明",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312304,
        "order_no": 3,
        "required": false,
        "db_column": "description",
        "dict_code": null,
        "field_code": "description",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313050,
        "label": "展示顺序",
        "remark": "数值越小越靠前。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312304,
        "order_no": 4,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313051,
        "label": "是否启用",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312304,
        "order_no": 5,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313052,
        "label": "公司简介标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312303,
        "order_no": 1,
        "required": false,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313053,
        "label": "公司简介摘要",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312303,
        "order_no": 2,
        "required": false,
        "db_column": "summary",
        "dict_code": null,
        "field_code": "summary",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313054,
        "label": "公司简介正文",
        "remark": "HTML 格式的公司简介正文。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312303,
        "order_no": 3,
        "required": false,
        "db_column": "content_html",
        "dict_code": null,
        "field_code": "contentHtml",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313055,
        "label": "成立年份",
        "remark": "用于计算行业年限。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312303,
        "order_no": 4,
        "required": false,
        "db_column": "founded_year",
        "dict_code": null,
        "field_code": "foundedYear",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313056,
        "label": "客户数量",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312303,
        "order_no": 5,
        "required": false,
        "db_column": "customer_count",
        "dict_code": null,
        "field_code": "customerCount",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313057,
        "label": "团队规模",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312303,
        "order_no": 6,
        "required": false,
        "db_column": "team_size",
        "dict_code": null,
        "field_code": "teamSize",
        "max_length": 32,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313058,
        "label": "合作伙伴名称",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312302,
        "order_no": 1,
        "required": true,
        "db_column": "name",
        "dict_code": null,
        "field_code": "name",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313059,
        "label": "合作伙伴链接",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312302,
        "order_no": 2,
        "required": false,
        "db_column": "link_url",
        "dict_code": null,
        "field_code": "linkUrl",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313060,
        "label": "展示顺序",
        "remark": "数值越小越靠前。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312302,
        "order_no": 3,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313061,
        "label": "是否启用",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312302,
        "order_no": 4,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313062,
        "label": "轮播图标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312301,
        "order_no": 1,
        "required": true,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": 128,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313063,
        "label": "轮播图副标题",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312301,
        "order_no": 2,
        "required": false,
        "db_column": "subtitle",
        "dict_code": null,
        "field_code": "subtitle",
        "max_length": 255,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313064,
        "label": "跳转地址",
        "remark": "轮播图点击后的跳转地址。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312301,
        "order_no": 3,
        "required": false,
        "db_column": "link_url",
        "dict_code": null,
        "field_code": "linkUrl",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-13T16:50:00",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313065,
        "label": "展示顺序",
        "remark": "数值越小越靠前。",
        "creator": null,
        "updater": null,
        "model_id": -2026081312301,
        "order_no": 4,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026081313066,
        "label": "是否启用",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081312301,
        "order_no": 5,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-13T12:30:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-13T12:50:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262950307594240,
        "label": "新闻标题",
        "remark": "最长 180 个字符",
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 1,
        "required": true,
        "db_column": "title",
        "dict_code": null,
        "field_code": "title",
        "max_length": 180,
        "serialized": false,
        "create_time": "2026-08-20T10:21:37.217207",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:21:37.217207",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262950315982848,
        "label": "新闻分类",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 2,
        "required": false,
        "db_column": "category",
        "dict_code": null,
        "field_code": "category",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-20T10:21:37.219208",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:21:37.219208",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262950324371456,
        "label": "新闻摘要",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 3,
        "required": false,
        "db_column": "summary",
        "dict_code": null,
        "field_code": "summary",
        "max_length": 512,
        "serialized": false,
        "create_time": "2026-08-20T10:21:37.221209",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:21:37.221209",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262950328565760,
        "label": "作者",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 4,
        "required": false,
        "db_column": "author",
        "dict_code": null,
        "field_code": "author",
        "max_length": 64,
        "serialized": false,
        "create_time": "2026-08-20T10:21:37.222213",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:21:37.222213",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262950336954368,
        "label": "发布时间",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 5,
        "required": false,
        "db_column": "published_at",
        "dict_code": null,
        "field_code": "publishedAt",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T10:21:37.224209",
        "kotlin_type": "java.time.LocalDateTime",
        "natural_key": false,
        "update_time": "2026-08-20T10:21:37.224209",
        "enum_storage": null,
        "form_control": "datetime",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262950345342976,
        "label": "新闻正文",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 6,
        "required": false,
        "db_column": "content_html",
        "dict_code": null,
        "field_code": "contentHtml",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T10:21:37.226213",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:21:37.226213",
        "enum_storage": null,
        "form_control": "textarea",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": 2090262950353731584,
        "label": "发布状态",
        "remark": "PUBLISHED 或 DRAFT",
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 7,
        "required": true,
        "db_column": "status",
        "dict_code": null,
        "field_code": "status",
        "max_length": 16,
        "serialized": false,
        "create_time": "2026-08-20T10:21:37.228228",
        "kotlin_type": "String",
        "natural_key": false,
        "update_time": "2026-08-20T10:21:37.228228",
        "enum_storage": null,
        "form_control": "input",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026082013039,
        "label": "展示顺序",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 9,
        "required": true,
        "db_column": "sort_order",
        "dict_code": null,
        "field_code": "sortOrder",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T13:03:00",
        "kotlin_type": "Int",
        "natural_key": false,
        "update_time": "2026-08-20T13:03:00",
        "enum_storage": null,
        "form_control": "number",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    },
    {
        "id": -2026082013040,
        "label": "是否启用",
        "remark": null,
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 10,
        "required": true,
        "db_column": "enabled",
        "dict_code": null,
        "field_code": "enabled",
        "max_length": null,
        "serialized": false,
        "create_time": "2026-08-20T13:03:00",
        "kotlin_type": "Boolean",
        "natural_key": false,
        "update_time": "2026-08-20T13:03:00",
        "enum_storage": null,
        "form_control": "switch",
        "form_visible": true,
        "list_visible": true,
        "default_value": null,
        "create_writable": true,
        "update_writable": true
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_relation
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_relation, $code_studio_baseline$
[
    {
        "id": -202608210052001,
        "label": "封面图片文件",
        "creator": null,
        "updater": null,
        "model_id": -202608210050003,
        "order_no": 7,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T00:50:00",
        "join_column": "cover_file_id",
        "update_time": "2026-08-21T00:50:00",
        "form_visible": false,
        "list_visible": false,
        "relation_code": "coverFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": 2090262737719296000,
        "label": "封面文件",
        "creator": null,
        "updater": null,
        "model_id": -2026081512001,
        "order_no": 20,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-20T10:20:46.532017",
        "join_column": "cover_file_id",
        "update_time": "2026-08-20T10:20:46.532017",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "coverFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081314001,
        "label": "微信二维码文件",
        "creator": null,
        "updater": null,
        "model_id": -2026081312311,
        "order_no": 10,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-13T12:30:00",
        "join_column": "wechat_qr_file_id",
        "update_time": "2026-08-13T12:50:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "wechatQrFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081314002,
        "label": "证书图片文件",
        "creator": null,
        "updater": null,
        "model_id": -2026081312305,
        "order_no": 10,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-13T12:30:00",
        "join_column": "image_file_id",
        "update_time": "2026-08-13T12:50:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "imageFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081314003,
        "label": "公司封面文件",
        "creator": null,
        "updater": null,
        "model_id": -2026081312303,
        "order_no": 10,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-13T12:30:00",
        "join_column": "cover_file_id",
        "update_time": "2026-08-13T12:50:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "coverFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081314004,
        "label": "合作伙伴 Logo 文件",
        "creator": null,
        "updater": null,
        "model_id": -2026081312302,
        "order_no": 10,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-13T12:30:00",
        "join_column": "logo_file_id",
        "update_time": "2026-08-13T12:50:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "logoFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -2026081314005,
        "label": "轮播图片文件",
        "creator": null,
        "updater": null,
        "model_id": -2026081312301,
        "order_no": 10,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-13T12:30:00",
        "join_column": "image_file_id",
        "update_time": "2026-08-13T12:50:00",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "imageFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": 2090262950366314496,
        "label": "封面文件",
        "creator": null,
        "updater": null,
        "model_id": -2026081011001,
        "order_no": 4,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-20T10:21:37.23122",
        "join_column": "cover_file_id",
        "update_time": "2026-08-20T10:21:37.23122",
        "form_visible": true,
        "list_visible": true,
        "relation_code": "coverFile",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5026,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_dto
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_dto, $code_studio_baseline$
[
    {
        "id": -202608210053017,
        "kind": "OUTPUT",
        "name": "招聘职位详情输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "职位编号。"
                },
                "description": "职位编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "title",
                "schema": {
                    "type": "string",
                    "description": "职位名称。"
                },
                "description": "职位名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "department",
                "schema": {
                    "type": "string",
                    "description": "所属部门。"
                },
                "description": "所属部门。",
                "nullability": "NULLABLE"
            },
            {
                "name": "location",
                "schema": {
                    "type": "string",
                    "description": "工作地点。"
                },
                "description": "工作地点。",
                "nullability": "NULLABLE"
            },
            {
                "name": "education",
                "schema": {
                    "type": "string",
                    "description": "学历要求。"
                },
                "description": "学历要求。",
                "nullability": "NULLABLE"
            },
            {
                "name": "employmentType",
                "schema": {
                    "type": "string",
                    "description": "用工类型。"
                },
                "description": "用工类型。",
                "nullability": "NULLABLE"
            },
            {
                "name": "summary",
                "schema": {
                    "type": "string",
                    "description": "职位摘要。"
                },
                "description": "职位摘要。",
                "nullability": "NULLABLE"
            },
            {
                "name": "responsibilities",
                "schema": {
                    "type": "string",
                    "description": "岗位职责。"
                },
                "description": "岗位职责。",
                "nullability": "NULLABLE"
            },
            {
                "name": "requirements",
                "schema": {
                    "type": "string",
                    "description": "任职要求。"
                },
                "description": "任职要求。",
                "nullability": "NULLABLE"
            },
            {
                "name": "preferred",
                "schema": {
                    "type": "string",
                    "description": "优先条件。"
                },
                "description": "优先条件。",
                "nullability": "NULLABLE"
            },
            {
                "name": "detailHtml",
                "schema": {
                    "type": "string",
                    "description": "职位详情 HTML。"
                },
                "description": "职位详情 HTML。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            },
            {
                "name": "createTime",
                "schema": {
                    "type": "string",
                    "description": "创建时间。"
                },
                "description": "创建时间。",
                "nullability": "NULLABLE"
            },
            {
                "name": "updateTime",
                "schema": {
                    "type": "string",
                    "description": "更新时间。"
                },
                "description": "更新时间。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "jobDetailOutput",
        "class_name": "JobDetailOutput",
        "feature_id": -202608221200046,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "招聘职位详情输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053016,
        "kind": "OUTPUT",
        "name": "招聘职位列表输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "职位编号。"
                },
                "description": "职位编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "title",
                "schema": {
                    "type": "string",
                    "description": "职位名称。"
                },
                "description": "职位名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "department",
                "schema": {
                    "type": "string",
                    "description": "所属部门。"
                },
                "description": "所属部门。",
                "nullability": "NULLABLE"
            },
            {
                "name": "location",
                "schema": {
                    "type": "string",
                    "description": "工作地点。"
                },
                "description": "工作地点。",
                "nullability": "NULLABLE"
            },
            {
                "name": "education",
                "schema": {
                    "type": "string",
                    "description": "学历要求。"
                },
                "description": "学历要求。",
                "nullability": "NULLABLE"
            },
            {
                "name": "employmentType",
                "schema": {
                    "type": "string",
                    "description": "用工类型。"
                },
                "description": "用工类型。",
                "nullability": "NULLABLE"
            },
            {
                "name": "summary",
                "schema": {
                    "type": "string",
                    "description": "职位摘要。"
                },
                "description": "职位摘要。",
                "nullability": "NULLABLE"
            },
            {
                "name": "responsibilities",
                "schema": {
                    "type": "string",
                    "description": "岗位职责。"
                },
                "description": "岗位职责。",
                "nullability": "NULLABLE"
            },
            {
                "name": "requirements",
                "schema": {
                    "type": "string",
                    "description": "任职要求。"
                },
                "description": "任职要求。",
                "nullability": "NULLABLE"
            },
            {
                "name": "preferred",
                "schema": {
                    "type": "string",
                    "description": "优先条件。"
                },
                "description": "优先条件。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "jobListOutput",
        "class_name": "JobListOutput",
        "feature_id": -202608221200046,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "招聘职位列表输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053015,
        "kind": "OUTPUT",
        "name": "线索提交输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "线索编号。"
                },
                "description": "线索编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "createTime",
                "schema": {
                    "type": "string",
                    "description": "提交时间。"
                },
                "description": "提交时间。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "leadSubmitOutput",
        "class_name": "LeadSubmitOutput",
        "feature_id": -202608221200043,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "线索提交结果。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053014,
        "kind": "INPUT",
        "name": "演示预约输入",
        "fields": [
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "联系人。"
                },
                "description": "联系人。",
                "nullability": "NON_NULL"
            },
            {
                "name": "company",
                "schema": {
                    "type": "string",
                    "description": "公司。"
                },
                "description": "公司。",
                "nullability": "NON_NULL"
            },
            {
                "name": "phone",
                "schema": {
                    "type": "string",
                    "description": "手机号。"
                },
                "description": "手机号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "email",
                "schema": {
                    "type": "string",
                    "description": "联系邮箱。"
                },
                "description": "联系邮箱。",
                "nullability": "NULLABLE"
            },
            {
                "name": "preferredDate",
                "schema": {
                    "type": "string",
                    "description": "预约日期。"
                },
                "description": "预约日期。",
                "nullability": "NULLABLE"
            },
            {
                "name": "preferredWindow",
                "schema": {
                    "type": "string",
                    "description": "期望时间段。"
                },
                "description": "期望时间段。",
                "nullability": "NULLABLE"
            },
            {
                "name": "topic",
                "schema": {
                    "type": "string",
                    "description": "演示主题。"
                },
                "description": "演示主题。",
                "nullability": "NULLABLE"
            },
            {
                "name": "message",
                "schema": {
                    "type": "string",
                    "description": "补充说明。"
                },
                "description": "补充说明。",
                "nullability": "NULLABLE"
            },
            {
                "name": "source",
                "schema": {
                    "type": "string",
                    "description": "线索来源。"
                },
                "description": "线索来源。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "demoBookingInput",
        "class_name": "DemoBookingInput",
        "feature_id": -202608221200043,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "演示预约表单输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053013,
        "kind": "INPUT",
        "name": "联系咨询输入",
        "fields": [
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "称呼。"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "称呼。"
                            }
                        ],
                        "qualifiedName": "io.ktor.openapi.JsonSchema.Description"
                    },
                    {
                        "arguments": [
                            {
                                "kind": "INTEGER",
                                "value": "64"
                            }
                        ],
                        "qualifiedName": "io.ktor.openapi.JsonSchema.MaxLength"
                    }
                ],
                "description": "称呼。",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "联系人不能为空",
                        "parameters": {
                        }
                    },
                    {
                        "code": "maxLength",
                        "message": "联系人长度不能超过64",
                        "parameters": {
                            "value": "64"
                        }
                    }
                ]
            },
            {
                "name": "phone",
                "schema": {
                    "type": "string",
                    "description": "手机号。"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "手机号。"
                            }
                        ],
                        "qualifiedName": "io.ktor.openapi.JsonSchema.Description"
                    },
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "^1[3-9]\\d{9}$"
                            }
                        ],
                        "qualifiedName": "io.ktor.openapi.JsonSchema.Pattern"
                    }
                ],
                "description": "手机号。",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "手机号不能为空",
                        "parameters": {
                        }
                    }
                ]
            },
            {
                "name": "message",
                "schema": {
                    "type": "string",
                    "description": "咨询内容。"
                },
                "annotations": [
                    {
                        "arguments": [
                            {
                                "kind": "STRING",
                                "value": "咨询内容。"
                            }
                        ],
                        "qualifiedName": "io.ktor.openapi.JsonSchema.Description"
                    },
                    {
                        "arguments": [
                            {
                                "kind": "INTEGER",
                                "value": "1"
                            }
                        ],
                        "qualifiedName": "io.ktor.openapi.JsonSchema.MinLength"
                    },
                    {
                        "arguments": [
                            {
                                "kind": "INTEGER",
                                "value": "4000"
                            }
                        ],
                        "qualifiedName": "io.ktor.openapi.JsonSchema.MaxLength"
                    }
                ],
                "description": "咨询内容。",
                "nullability": "NON_NULL",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "咨询内容不能为空",
                        "parameters": {
                        }
                    },
                    {
                        "code": "maxLength",
                        "message": "咨询内容长度不能超过4000",
                        "parameters": {
                            "value": "4000"
                        }
                    }
                ]
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "contactLeadInput",
        "class_name": "ContactLeadInput",
        "feature_id": -202608221200043,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "联系咨询表单输入。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053012,
        "kind": "OUTPUT",
        "name": "合作伙伴输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "合作伙伴编号。"
                },
                "description": "合作伙伴编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "合作伙伴名称。"
                },
                "description": "合作伙伴名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "logoUrl",
                "schema": {
                    "type": "string",
                    "description": "标志地址。"
                },
                "description": "标志地址。",
                "nullability": "NON_NULL"
            },
            {
                "name": "linkUrl",
                "schema": {
                    "type": "string",
                    "description": "跳转地址。"
                },
                "description": "跳转地址。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            },
            {
                "name": "createTime",
                "schema": {
                    "type": "string",
                    "description": "创建时间。"
                },
                "description": "创建时间。",
                "nullability": "NULLABLE"
            },
            {
                "name": "updateTime",
                "schema": {
                    "type": "string",
                    "description": "更新时间。"
                },
                "description": "更新时间。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "partnerOutput",
        "class_name": "PartnerOutput",
        "feature_id": -202608221200041,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "合作伙伴公开输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053011,
        "kind": "OUTPUT",
        "name": "首页轮播输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "轮播编号。"
                },
                "description": "轮播编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "title",
                "schema": {
                    "type": "string",
                    "description": "标题。"
                },
                "description": "标题。",
                "nullability": "NON_NULL"
            },
            {
                "name": "subtitle",
                "schema": {
                    "type": "string",
                    "description": "副标题。"
                },
                "description": "副标题。",
                "nullability": "NULLABLE"
            },
            {
                "name": "imageUrl",
                "schema": {
                    "type": "string",
                    "description": "图片地址。"
                },
                "description": "图片地址。",
                "nullability": "NON_NULL"
            },
            {
                "name": "linkUrl",
                "schema": {
                    "type": "string",
                    "description": "跳转地址。"
                },
                "description": "跳转地址。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            },
            {
                "name": "createTime",
                "schema": {
                    "type": "string",
                    "description": "创建时间。"
                },
                "description": "创建时间。",
                "nullability": "NULLABLE"
            },
            {
                "name": "updateTime",
                "schema": {
                    "type": "string",
                    "description": "更新时间。"
                },
                "description": "更新时间。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "bannerOutput",
        "class_name": "BannerOutput",
        "feature_id": -202608221200041,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "首页轮播公开输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053010,
        "kind": "STRUCTURE",
        "name": "新闻分类统计",
        "fields": [
            {
                "name": "total",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "总数",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "启用数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "published",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "发布数量",
                "nullability": "NON_NULL"
            },
            {
                "name": "draft",
                "kotlinType": {
                    "nullable": false,
                    "arguments": [
                    ],
                    "qualifiedName": "kotlin.Long"
                },
                "description": "草稿数量",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 4,
        "dto_code": "newsCategoryCount",
        "class_name": "NewsCategoryCount",
        "feature_id": -202608221200040,
        "visibility": "INTERNAL",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "看板内部新闻分类统计。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:20:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053009,
        "kind": "OUTPUT",
        "name": "新闻数量输出",
        "fields": [
            {
                "name": "total",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "总数。"
                },
                "description": "总数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "启用数。"
                },
                "description": "启用数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "published",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "发布数。"
                },
                "description": "发布数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "draft",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "草稿数。"
                },
                "description": "草稿数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "companyNews",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "企业新闻数。"
                },
                "description": "企业新闻数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "industryNews",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "行业动态数。"
                },
                "description": "行业动态数。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "newsCountOutput",
        "class_name": "NewsCountOutput",
        "feature_id": -202608221200040,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "新闻数量输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053008,
        "kind": "OUTPUT",
        "name": "内容数量输出",
        "fields": [
            {
                "name": "total",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "总数。"
                },
                "description": "总数。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "启用数。"
                },
                "description": "启用数。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "contentCountOutput",
        "class_name": "ContentCountOutput",
        "feature_id": -202608221200040,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "通用内容数量输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053007,
        "kind": "OUTPUT",
        "name": "看板汇总输出",
        "fields": [
            {
                "name": "products",
                "schema": {
                    "typeRef": {
                        "dtoCode": "contentCountOutput"
                    },
                    "description": "产品统计。"
                },
                "description": "产品统计。",
                "nullability": "NON_NULL"
            },
            {
                "name": "solutions",
                "schema": {
                    "typeRef": {
                        "dtoCode": "contentCountOutput"
                    },
                    "description": "解决方案统计。"
                },
                "description": "解决方案统计。",
                "nullability": "NON_NULL"
            },
            {
                "name": "news",
                "schema": {
                    "typeRef": {
                        "dtoCode": "newsCountOutput"
                    },
                    "description": "新闻统计。"
                },
                "description": "新闻统计。",
                "nullability": "NON_NULL"
            },
            {
                "name": "about",
                "schema": {
                    "typeRef": {
                        "dtoCode": "contentCountOutput"
                    },
                    "description": "关于我们统计。"
                },
                "description": "关于我们统计。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "dashboardCountsOutput",
        "class_name": "DashboardCountsOutput",
        "feature_id": -202608221200040,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "内容管理看板汇总输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053006,
        "kind": "OUTPUT",
        "name": "看板模块输出",
        "fields": [
            {
                "name": "key",
                "schema": {
                    "type": "string",
                    "description": "模块标识。"
                },
                "description": "模块标识。",
                "nullability": "NON_NULL"
            },
            {
                "name": "title",
                "schema": {
                    "type": "string",
                    "description": "模块标题。"
                },
                "description": "模块标题。",
                "nullability": "NON_NULL"
            },
            {
                "name": "description",
                "schema": {
                    "type": "string",
                    "description": "模块说明。"
                },
                "description": "模块说明。",
                "nullability": "NON_NULL"
            },
            {
                "name": "route",
                "schema": {
                    "type": "string",
                    "description": "管理路由。"
                },
                "description": "管理路由。",
                "nullability": "NON_NULL"
            },
            {
                "name": "apiPrefix",
                "schema": {
                    "type": "string",
                    "description": "接口前缀。"
                },
                "description": "接口前缀。",
                "nullability": "NON_NULL"
            },
            {
                "name": "category",
                "schema": {
                    "type": "string",
                    "description": "内容分类。"
                },
                "description": "内容分类。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "manageable",
                "schema": {
                    "type": "boolean",
                    "description": "是否可管理。"
                },
                "description": "是否可管理。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "BOOLEAN",
                    "value": "true"
                }
            },
            {
                "name": "totalCount",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "总数。"
                },
                "description": "总数。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "INTEGER",
                    "value": "0"
                }
            },
            {
                "name": "enabledCount",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "启用数。"
                },
                "description": "启用数。",
                "nullability": "NON_NULL",
                "defaultValue": {
                    "kind": "INTEGER",
                    "value": "0"
                }
            },
            {
                "name": "publishedCount",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "发布数。"
                },
                "description": "发布数。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            },
            {
                "name": "draftCount",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "草稿数。"
                },
                "description": "草稿数。",
                "nullability": "NULLABLE",
                "defaultValue": {
                    "kind": "NULL"
                }
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "dashboardModuleOutput",
        "class_name": "DashboardModuleOutput",
        "feature_id": -202608221200040,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "内容管理看板模块输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053005,
        "kind": "OUTPUT",
        "name": "内容看板输出",
        "fields": [
            {
                "name": "modules",
                "schema": {
                    "type": "array",
                    "items": {
                        "typeRef": {
                            "dtoCode": "dashboardModuleOutput"
                        }
                    },
                    "description": "内容模块。"
                },
                "description": "内容模块。",
                "nullability": "NON_NULL"
            },
            {
                "name": "counts",
                "schema": {
                    "typeRef": {
                        "dtoCode": "dashboardCountsOutput"
                    },
                    "description": "汇总统计。"
                },
                "description": "汇总统计。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "dashboardOutput",
        "class_name": "DashboardOutput",
        "feature_id": -202608221200040,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "内容管理看板输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053004,
        "kind": "OUTPUT",
        "name": "富文本内容详情输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "内容编号。"
                },
                "description": "内容编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "内容名称。"
                },
                "description": "内容名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "category",
                "schema": {
                    "type": "string",
                    "description": "内容分类。"
                },
                "description": "内容分类。",
                "nullability": "NULLABLE"
            },
            {
                "name": "summary",
                "schema": {
                    "type": "string",
                    "description": "内容摘要。"
                },
                "description": "内容摘要。",
                "nullability": "NULLABLE"
            },
            {
                "name": "coverUrl",
                "schema": {
                    "type": "string",
                    "description": "封面地址。"
                },
                "description": "封面地址。",
                "nullability": "NULLABLE"
            },
            {
                "name": "detailHtml",
                "schema": {
                    "type": "string",
                    "description": "详情 HTML。"
                },
                "description": "详情 HTML。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            },
            {
                "name": "createTime",
                "schema": {
                    "type": "string",
                    "description": "创建时间。"
                },
                "description": "创建时间。",
                "nullability": "NULLABLE"
            },
            {
                "name": "updateTime",
                "schema": {
                    "type": "string",
                    "description": "更新时间。"
                },
                "description": "更新时间。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "richContentDetailOutput",
        "class_name": "RichContentDetailOutput",
        "feature_id": -202608221200039,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "产品与解决方案详情输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053003,
        "kind": "OUTPUT",
        "name": "富文本内容列表输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "内容编号。"
                },
                "description": "内容编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "内容名称。"
                },
                "description": "内容名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "category",
                "schema": {
                    "type": "string",
                    "description": "内容分类。"
                },
                "description": "内容分类。",
                "nullability": "NULLABLE"
            },
            {
                "name": "summary",
                "schema": {
                    "type": "string",
                    "description": "内容摘要。"
                },
                "description": "内容摘要。",
                "nullability": "NULLABLE"
            },
            {
                "name": "coverUrl",
                "schema": {
                    "type": "string",
                    "description": "封面地址。"
                },
                "description": "封面地址。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            },
            {
                "name": "updateTime",
                "schema": {
                    "type": "string",
                    "description": "更新时间。"
                },
                "description": "更新时间。",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "richContentListOutput",
        "class_name": "RichContentListOutput",
        "feature_id": -202608221200039,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "产品与解决方案列表输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053002,
        "kind": "OUTPUT",
        "name": "资质证书输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "记录编号。"
                },
                "description": "记录编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "name",
                "schema": {
                    "type": "string",
                    "description": "证书名称。"
                },
                "description": "证书名称。",
                "nullability": "NON_NULL"
            },
            {
                "name": "imageUrl",
                "schema": {
                    "type": "string",
                    "description": "图片地址。"
                },
                "description": "图片地址。",
                "nullability": "NON_NULL"
            },
            {
                "name": "description",
                "schema": {
                    "type": "string",
                    "description": "说明。"
                },
                "description": "说明。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "certificateOutput",
        "class_name": "CertificateOutput",
        "feature_id": -202608221200036,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "公司资质证书公开输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608210053001,
        "kind": "OUTPUT",
        "name": "发展历程输出",
        "fields": [
            {
                "name": "id",
                "schema": {
                    "type": "integer",
                    "format": "int64",
                    "description": "记录编号。"
                },
                "description": "记录编号。",
                "nullability": "NON_NULL"
            },
            {
                "name": "yearLabel",
                "schema": {
                    "type": "string",
                    "description": "年份标签。"
                },
                "description": "年份标签。",
                "nullability": "NON_NULL"
            },
            {
                "name": "title",
                "schema": {
                    "type": "string",
                    "description": "标题。"
                },
                "description": "标题。",
                "nullability": "NULLABLE"
            },
            {
                "name": "description",
                "schema": {
                    "type": "string",
                    "description": "说明。"
                },
                "description": "说明。",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "schema": {
                    "type": "integer",
                    "format": "int32",
                    "description": "展示顺序。"
                },
                "description": "展示顺序。",
                "nullability": "NON_NULL"
            },
            {
                "name": "enabled",
                "schema": {
                    "type": "boolean",
                    "description": "是否启用。"
                },
                "description": "是否启用。",
                "nullability": "NON_NULL"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "historyOutput",
        "class_name": "HistoryOutput",
        "feature_id": -202608221200036,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "公司发展历程公开输出。",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:17:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": null
    },
    {
        "id": -202608190012007,
        "kind": "INPUT",
        "name": "新闻输入",
        "fields": [
            {
                "name": "title",
                "sourcePath": "title",
                "nullability": "INHERIT",
                "validations": [
                    {
                        "code": "notBlank",
                        "message": "新闻标题不能为空",
                        "parameters": {
                        }
                    },
                    {
                        "code": "maxLength",
                        "message": "新闻标题长度不能超过180",
                        "parameters": {
                            "value": "180"
                        }
                    }
                ]
            },
            {
                "name": "category",
                "sourcePath": "category",
                "nullability": "INHERIT",
                "validations": [
                    {
                        "code": "maxLength",
                        "message": "新闻分类长度不能超过64",
                        "parameters": {
                            "value": "64"
                        }
                    }
                ]
            },
            {
                "name": "summary",
                "sourcePath": "summary",
                "nullability": "INHERIT",
                "validations": [
                    {
                        "code": "maxLength",
                        "message": "新闻摘要长度不能超过512",
                        "parameters": {
                            "value": "512"
                        }
                    }
                ]
            },
            {
                "name": "coverFileId",
                "sourcePath": "coverFileId",
                "nullability": "INHERIT"
            },
            {
                "name": "author",
                "sourcePath": "author",
                "nullability": "INHERIT",
                "validations": [
                    {
                        "code": "maxLength",
                        "message": "新闻作者长度不能超过64",
                        "parameters": {
                            "value": "64"
                        }
                    }
                ]
            },
            {
                "name": "publishedAt",
                "sourcePath": "publishedAt",
                "nullability": "INHERIT"
            },
            {
                "name": "contentHtml",
                "sourcePath": "contentHtml",
                "nullability": "INHERIT"
            },
            {
                "name": "status",
                "sourcePath": "status",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "sourcePath": "sortOrder",
                "nullability": "NULLABLE"
            },
            {
                "name": "enabled",
                "sourcePath": "enabled",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "dto_code": "newsRequest",
        "class_name": "NewsInput",
        "feature_id": -202608221200045,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-19T00:12:00",
        "description": "Migrated from entity projection metadata for 站点新闻",
        "super_types": [
        ],
        "update_time": "2026-08-20T18:11:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": -2026081011001
    },
    {
        "id": -202608190012006,
        "kind": "VIEW",
        "name": "新闻详情视图",
        "fields": [
            {
                "name": "id",
                "sourcePath": "id",
                "nullability": "INHERIT"
            },
            {
                "name": "title",
                "sourcePath": "title",
                "nullability": "INHERIT"
            },
            {
                "name": "category",
                "sourcePath": "category",
                "nullability": "INHERIT"
            },
            {
                "name": "summary",
                "sourcePath": "summary",
                "nullability": "INHERIT"
            },
            {
                "name": "coverUrl",
                "sourcePath": "coverFile.url",
                "nullability": "INHERIT"
            },
            {
                "name": "author",
                "sourcePath": "author",
                "nullability": "INHERIT"
            },
            {
                "name": "publishedAt",
                "sourcePath": "publishedAt",
                "nullability": "INHERIT"
            },
            {
                "name": "contentHtml",
                "sourcePath": "contentHtml",
                "nullability": "INHERIT"
            },
            {
                "name": "status",
                "sourcePath": "status",
                "nullability": "INHERIT"
            },
            {
                "name": "sortOrder",
                "sourcePath": "sortOrder",
                "nullability": "INHERIT"
            },
            {
                "name": "enabled",
                "sourcePath": "enabled",
                "nullability": "INHERIT"
            },
            {
                "name": "createTime",
                "sourcePath": "createTime",
                "nullability": "INHERIT"
            },
            {
                "name": "updateTime",
                "sourcePath": "updateTime",
                "nullability": "INHERIT"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "newsDetailView",
        "class_name": "NewsDetailView",
        "feature_id": -202608221200045,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-19T00:12:00",
        "description": "Migrated from entity projection metadata for 站点新闻",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:12:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": -2026081011001
    },
    {
        "id": -202608190012005,
        "kind": "VIEW",
        "name": "新闻列表视图",
        "fields": [
            {
                "name": "id",
                "sourcePath": "id",
                "nullability": "INHERIT"
            },
            {
                "name": "title",
                "sourcePath": "title",
                "nullability": "INHERIT"
            },
            {
                "name": "category",
                "sourcePath": "category",
                "nullability": "INHERIT"
            },
            {
                "name": "summary",
                "sourcePath": "summary",
                "nullability": "INHERIT"
            },
            {
                "name": "coverUrl",
                "sourcePath": "coverFile.url",
                "nullability": "INHERIT"
            },
            {
                "name": "author",
                "sourcePath": "author",
                "nullability": "INHERIT"
            },
            {
                "name": "publishedAt",
                "sourcePath": "publishedAt",
                "nullability": "INHERIT"
            },
            {
                "name": "status",
                "sourcePath": "status",
                "nullability": "INHERIT"
            },
            {
                "name": "sortOrder",
                "sourcePath": "sortOrder",
                "nullability": "INHERIT"
            },
            {
                "name": "enabled",
                "sourcePath": "enabled",
                "nullability": "INHERIT"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "newsListView",
        "class_name": "NewsListView",
        "feature_id": -202608221200045,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-19T00:12:00",
        "description": "Migrated from entity projection metadata for 站点新闻",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:12:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": -2026081011001
    },
    {
        "id": -202608190012004,
        "kind": "INPUT",
        "name": "资讯请求",
        "fields": [
            {
                "name": "title",
                "sourcePath": "title",
                "nullability": "INHERIT"
            },
            {
                "name": "category",
                "sourcePath": "category",
                "nullability": "INHERIT"
            },
            {
                "name": "summary",
                "sourcePath": "summary",
                "nullability": "INHERIT"
            },
            {
                "name": "coverFileId",
                "sourcePath": "coverFileId",
                "nullability": "INHERIT"
            },
            {
                "name": "author",
                "sourcePath": "author",
                "nullability": "INHERIT"
            },
            {
                "name": "sourceName",
                "sourcePath": "sourceName",
                "nullability": "INHERIT"
            },
            {
                "name": "sourceUrl",
                "sourcePath": "sourceUrl",
                "nullability": "INHERIT"
            },
            {
                "name": "publishedAt",
                "sourcePath": "publishedAt",
                "nullability": "INHERIT"
            },
            {
                "name": "contentHtml",
                "sourcePath": "contentHtml",
                "nullability": "INHERIT"
            },
            {
                "name": "featured",
                "sourcePath": "featured",
                "nullability": "NULLABLE"
            },
            {
                "name": "featuredOrder",
                "sourcePath": "featuredOrder",
                "nullability": "NULLABLE"
            },
            {
                "name": "status",
                "sourcePath": "status",
                "nullability": "NULLABLE"
            },
            {
                "name": "sortOrder",
                "sourcePath": "sortOrder",
                "nullability": "NULLABLE"
            },
            {
                "name": "enabled",
                "sourcePath": "enabled",
                "nullability": "NULLABLE"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "informationRequest",
        "class_name": "InformationRequest",
        "feature_id": -202608221200042,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-19T00:12:00",
        "description": "Migrated from entity projection metadata for 行业动态",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:12:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": -2026081512001
    },
    {
        "id": -202608190012003,
        "kind": "VIEW",
        "name": "资讯详情视图",
        "fields": [
            {
                "name": "id",
                "sourcePath": "id",
                "nullability": "INHERIT"
            },
            {
                "name": "title",
                "sourcePath": "title",
                "nullability": "INHERIT"
            },
            {
                "name": "category",
                "sourcePath": "category",
                "nullability": "INHERIT"
            },
            {
                "name": "summary",
                "sourcePath": "summary",
                "nullability": "INHERIT"
            },
            {
                "name": "coverUrl",
                "sourcePath": "coverFile.url",
                "nullability": "INHERIT"
            },
            {
                "name": "author",
                "sourcePath": "author",
                "nullability": "INHERIT"
            },
            {
                "name": "sourceName",
                "sourcePath": "sourceName",
                "nullability": "INHERIT"
            },
            {
                "name": "sourceUrl",
                "sourcePath": "sourceUrl",
                "nullability": "INHERIT"
            },
            {
                "name": "publishedAt",
                "sourcePath": "publishedAt",
                "nullability": "INHERIT"
            },
            {
                "name": "contentHtml",
                "sourcePath": "contentHtml",
                "nullability": "INHERIT"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "informationDetailView",
        "class_name": "InformationDetailView",
        "feature_id": -202608221200042,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-19T00:12:00",
        "description": "Migrated from entity projection metadata for 行业动态",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:12:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": -2026081512001
    },
    {
        "id": -202608190012002,
        "kind": "VIEW",
        "name": "资讯列表视图",
        "fields": [
            {
                "name": "id",
                "sourcePath": "id",
                "nullability": "INHERIT"
            },
            {
                "name": "title",
                "sourcePath": "title",
                "nullability": "INHERIT"
            },
            {
                "name": "category",
                "sourcePath": "category",
                "nullability": "INHERIT"
            },
            {
                "name": "summary",
                "sourcePath": "summary",
                "nullability": "INHERIT"
            },
            {
                "name": "publishedAt",
                "sourcePath": "publishedAt",
                "nullability": "INHERIT"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "informationListView",
        "class_name": "InformationListView",
        "feature_id": -202608221200042,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-19T00:12:00",
        "description": "Migrated from entity projection metadata for 行业动态",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:12:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": -2026081512001
    },
    {
        "id": -202608190012001,
        "kind": "VIEW",
        "name": "精选资讯视图",
        "fields": [
            {
                "name": "id",
                "sourcePath": "id",
                "nullability": "INHERIT"
            },
            {
                "name": "title",
                "sourcePath": "title",
                "nullability": "INHERIT"
            },
            {
                "name": "summary",
                "sourcePath": "summary",
                "nullability": "INHERIT"
            },
            {
                "name": "coverUrl",
                "sourcePath": "coverFile.url",
                "nullability": "INHERIT"
            },
            {
                "name": "publishedAt",
                "sourcePath": "publishedAt",
                "nullability": "INHERIT"
            }
        ],
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "dto_code": "informationFeaturedView",
        "class_name": "InformationFeaturedView",
        "feature_id": -202608221200042,
        "visibility": "PUBLIC",
        "annotations": [
        ],
        "create_time": "2026-08-19T00:12:00",
        "description": "Migrated from entity projection metadata for 行业动态",
        "super_types": [
        ],
        "update_time": "2026-08-25T12:12:00",
        "excluded_paths": [
        ],
        "selection_mode": "EXPLICIT",
        "source_model_id": -2026081512001
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_api_contract
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_api_contract, $code_studio_baseline$
[
    {
        "id": -202608210054006,
        "name": "招聘职位查询服务",
        "path": "/site/recruitment-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "RecruitmentService",
        "feature_id": -202608221200046,
        "operations": [
            {
                "name": "分页查询招聘职位",
                "path": "/site/recruitment-domain/jobs",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    },
                    {
                        "name": "page",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "分页参数"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "每页数量"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.site.recruitment.generated.dto.JobListOutput"
                                }
                            ],
                            "qualifiedName": "site.addzero.platform.core.PageResult"
                        }
                    },
                    "required": true
                },
                "operationCode": "jobs",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询招聘职位详情",
                "path": "/site/recruitment-domain/get",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "编号"
                    },
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "jobDetailOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "get",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "招聘职位列表和详情查询。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "recruitmentQueries",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210054005,
        "name": "客户线索提交服务",
        "path": "/site/lead-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "LeadSubmissionService",
        "feature_id": -202608221200043,
        "operations": [
            {
                "name": "提交联系咨询",
                "path": "/site/lead-domain/contact",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "request",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "contactLeadInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "请求参数"
                    },
                    {
                        "name": "ip",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "IP 地址"
                    },
                    {
                        "name": "userAgent",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "用户代理"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "leadSubmitOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "submitContact",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "提交演示预约",
                "path": "/site/lead-domain/demo",
                "method": "POST",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "request",
                        "schema": {
                            "typeRef": {
                                "dtoCode": "demoBookingInput"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "请求参数"
                    },
                    {
                        "name": "ip",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "IP 地址"
                    },
                    {
                        "name": "userAgent",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "用户代理"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "leadSubmitOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "submitDemo",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "联系咨询和演示预约提交。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "leadSubmission",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210054004,
        "name": "首页内容查询服务",
        "path": "/site/home-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "HomeService",
        "feature_id": -202608221200041,
        "operations": [
            {
                "name": "查询首页轮播",
                "path": "/site/home-domain/banners",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "bannerOutput"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "banners",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询合作伙伴",
                "path": "/site/home-domain/partners",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "partnerOutput"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "partners",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "首页轮播和合作伙伴查询。",
        "update_time": "2026-08-21T18:17:00",
        "contract_code": "homeQueries",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210054003,
        "name": "内容看板查询服务",
        "path": "/site/dashboard-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "DashboardService",
        "feature_id": -202608221200040,
        "operations": [
            {
                "name": "查询内容看板",
                "path": "/site/dashboard-domain/get",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "dashboardOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "get",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "内容管理看板统计。",
        "update_time": "2026-08-21T18:17:00",
        "contract_code": "dashboardQuery",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210054002,
        "name": "富文本内容查询服务",
        "path": "/site/content-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "ContentService",
        "feature_id": -202608221200039,
        "operations": [
            {
                "name": "分页查询富文本内容",
                "path": "/site/content-domain/list",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "kind",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.site.content.RichContentKind"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "类型"
                    },
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    },
                    {
                        "name": "category",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分类"
                    },
                    {
                        "name": "page",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "分页参数"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "每页数量"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "kotlinType": {
                            "nullable": false,
                            "arguments": [
                                {
                                    "nullable": false,
                                    "arguments": [
                                    ],
                                    "qualifiedName": "site.addzero.biz.site.content.generated.dto.RichContentListOutput"
                                }
                            ],
                            "qualifiedName": "site.addzero.platform.core.PageResult"
                        }
                    },
                    "required": true
                },
                "operationCode": "list",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询富文本内容详情",
                "path": "/site/content-domain/get",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "kind",
                        "schema": {
                            "kotlinType": {
                                "nullable": false,
                                "arguments": [
                                ],
                                "qualifiedName": "site.addzero.biz.site.content.RichContentKind"
                            }
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "类型"
                    },
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "编号"
                    },
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "richContentDetailOutput"
                        }
                    },
                    "required": true
                },
                "operationCode": "get",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "产品和解决方案公开查询。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "contentQueries",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -202608210054001,
        "name": "关于我们查询服务",
        "path": "/site/about-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "AboutService",
        "feature_id": -202608221200036,
        "operations": [
            {
                "name": "查询发展历程",
                "path": "/site/about-domain/history",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "historyOutput"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "history",
                "implementation": "SERVICE_ONLY"
            },
            {
                "name": "查询资质证书",
                "path": "/site/about-domain/certificates",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "publicOnly",
                        "schema": {
                            "type": "boolean"
                        },
                        "location": "QUERY",
                        "required": true,
                        "description": "仅公开数据"
                    }
                ],
                "responseBody": {
                    "schema": {
                        "type": "array",
                        "items": {
                            "typeRef": {
                                "dtoCode": "certificateOutput"
                            }
                        }
                    },
                    "required": true
                },
                "operationCode": "certificates",
                "implementation": "SERVICE_ONLY"
            }
        ],
        "create_time": "2026-08-21T00:50:00",
        "description": "公司发展历程和资质证书查询。",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "aboutQueries",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026082614001,
        "name": "行业动态查询服务",
        "path": "/site/information-domain",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "InformationQueryService",
        "feature_id": -202608221200042,
        "operations": [
            {
                "name": "查询最新行业动态",
                "path": "/site/information-domain/getLatestInformation",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                ],
                "permission": null,
                "callContext": false,
                "description": "按主键倒序查询最近发布、已启用且未逻辑删除的一条行业动态。",
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "informationDetailView"
                        }
                    },
                    "required": false,
                    "contentType": "application/json",
                    "description": "最新一条行业动态；没有符合条件的数据时 data 为 null。"
                },
                "authenticated": false,
                "operationCode": "getLatestInformation",
                "implementation": "SERVICE_ONLY",
                "responseEnvelope": false
            },
            {
                "name": "查询行业动态详情",
                "path": "/site/information-domain/getPublicInformation",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "PATH",
                        "required": true,
                        "description": "编号"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "informationDetailView"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "getPublicInformation",
                "implementation": "SERVICE_ONLY",
                "responseEnvelope": false
            },
            {
                "name": "查询推荐行业动态",
                "path": "/site/information-domain/listFeaturedInformation",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "limit",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "返回数量上限"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "list"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "informationFeaturedView"
                                    }
                                }
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "listFeaturedInformation",
                "implementation": "SERVICE_ONLY",
                "responseEnvelope": false
            },
            {
                "name": "分页查询行业动态",
                "path": "/site/information-domain/listPublicInformation",
                "method": "GET",
                "transport": "INTERNAL",
                "parameters": [
                    {
                        "name": "category",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分类"
                    },
                    {
                        "name": "page",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分页参数"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "每页数量"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "total",
                            "list"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "informationListView"
                                    }
                                }
                            },
                            "total": {
                                "type": "integer",
                                "format": "int64"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "listPublicInformation",
                "implementation": "SERVICE_ONLY",
                "responseEnvelope": false
            }
        ],
        "create_time": "2026-08-26T14:00:00",
        "description": "行业动态公开查询的内部领域服务，不安装 HTTP 路由。",
        "update_time": "2026-08-26T14:00:00",
        "contract_code": "informationQueries",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026081715201,
        "name": "官网登录服务",
        "path": "/api/public/login",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "class_name": "SiteLoginService",
        "feature_id": -202608221200044,
        "operations": [
            {
                "name": "管理员登录",
                "path": "/api/public/login",
                "method": "POST",
                "transport": "HTTP",
                "parameters": [
                ],
                "description": "校验官网前端使用的管理员账号。",
                "requestBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "username",
                            "password"
                        ],
                        "properties": {
                            "password": {
                                "type": "string",
                                "format": "password",
                                "description": "管理员密码。"
                            },
                            "username": {
                                "type": "string",
                                "description": "管理员用户名。"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json",
                    "description": "管理员登录凭据。"
                },
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "username",
                            "displayName",
                            "role"
                        ],
                        "properties": {
                            "role": {
                                "type": "string",
                                "description": "管理员角色标识。"
                            },
                            "username": {
                                "type": "string",
                                "description": "管理员用户名。"
                            },
                            "displayName": {
                                "type": "string",
                                "description": "管理员显示名称。"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json",
                    "description": "登录成功后的管理员基本信息。"
                },
                "authenticated": false,
                "operationCode": "login",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-17T15:20:00",
        "description": "为官网前端提供管理员账号校验，不签发令牌，也不启用接口鉴权。",
        "update_time": "2026-08-19T00:09:00",
        "contract_code": "siteLogin",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026081512401,
        "name": "公开行业动态服务",
        "path": "/api/public/information",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 11,
        "class_name": "PublicInformationService",
        "feature_id": -202608221200042,
        "operations": [
            {
                "name": "查询最新行业动态",
                "path": "/api/public/information/latest",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                ],
                "permission": null,
                "callContext": false,
                "description": "按主键倒序查询最近发布、已启用且未逻辑删除的一条行业动态。",
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "informationDetailView"
                        }
                    },
                    "required": false,
                    "contentType": "application/json",
                    "description": "最新一条行业动态；没有符合条件的数据时 data 为 null。"
                },
                "authenticated": false,
                "operationCode": "getLatestInformation",
                "implementation": "EXISTING_REST",
                "responseEnvelope": true
            },
            {
                "name": "查询行业动态详情",
                "path": "/api/public/information/{id}",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "PATH",
                        "required": true,
                        "description": "编号"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "informationDetailView"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "getPublicInformation",
                "implementation": "EXISTING_REST",
                "responseEnvelope": true
            },
            {
                "name": "查询推荐行业动态",
                "path": "/api/public/information/featured",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                    {
                        "name": "limit",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "返回数量上限"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "list"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "informationFeaturedView"
                                    }
                                }
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "listFeaturedInformation",
                "implementation": "EXISTING_REST",
                "responseEnvelope": true
            },
            {
                "name": "分页查询行业动态",
                "path": "/api/public/information",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                    {
                        "name": "category",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分类"
                    },
                    {
                        "name": "page",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分页参数"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "每页数量"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "total",
                            "list"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "informationListView"
                                    }
                                }
                            },
                            "total": {
                                "type": "integer",
                                "format": "int64"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "listPublicInformation",
                "implementation": "EXISTING_REST",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-15T12:00:00",
        "description": "行业动态。面向公开站点的查询契约。",
        "update_time": "2026-08-26T14:00:00",
        "contract_code": "publicIndustryInformation",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026081220002,
        "name": "站点配置服务",
        "path": "/api/public/config",
        "status": 0,
        "creator": null,
        "updater": null,
        "version": 6,
        "class_name": "SiteConfigServiceContract",
        "feature_id": -202608221200038,
        "operations": [
            {
                "name": "查询官网配置",
                "path": "/api/public/config",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                        ],
                        "properties": {
                            "email": {
                                "type": "string"
                            },
                            "icpNo": {
                                "type": "string"
                            },
                            "phone": {
                                "type": "string"
                            },
                            "address": {
                                "type": "string"
                            },
                            "siteName": {
                                "type": "string"
                            },
                            "updatedAt": {
                                "type": "string"
                            },
                            "wechatQrUrl": {
                                "type": "string"
                            },
                            "copyrightText": {
                                "type": "string"
                            },
                            "publicSecurityNo": {
                                "type": "string"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "getPublicConfig",
                "responseEnvelope": true
            },
            {
                "name": "修改官网配置",
                "path": "/api/public/config",
                "method": "PUT",
                "transport": "HTTP",
                "parameters": [
                ],
                "requestBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                        ],
                        "properties": {
                            "email": {
                                "type": "string"
                            },
                            "icpNo": {
                                "type": "string"
                            },
                            "phone": {
                                "type": "string"
                            },
                            "address": {
                                "type": "string"
                            },
                            "siteName": {
                                "type": "string"
                            },
                            "copyrightText": {
                                "type": "string"
                            },
                            "wechatQrFileId": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "publicSecurityNo": {
                                "type": "string"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                        ],
                        "properties": {
                            "email": {
                                "type": "string"
                            },
                            "icpNo": {
                                "type": "string"
                            },
                            "phone": {
                                "type": "string"
                            },
                            "address": {
                                "type": "string"
                            },
                            "siteName": {
                                "type": "string"
                            },
                            "updatedAt": {
                                "type": "string"
                            },
                            "wechatQrUrl": {
                                "type": "string"
                            },
                            "copyrightText": {
                                "type": "string"
                            },
                            "publicSecurityNo": {
                                "type": "string"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "updateConfig",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-12T20:00:00",
        "description": "站点配置的公开查询与后台单例维护契约",
        "update_time": "2026-08-19T14:26:00",
        "contract_code": "siteConfig",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026081220001,
        "name": "公司介绍服务",
        "path": "/api/public/about/company",
        "status": 0,
        "creator": null,
        "updater": null,
        "version": 6,
        "class_name": "CompanyProfileService",
        "feature_id": -202608221200036,
        "operations": [
            {
                "name": "查询公司介绍",
                "path": "/api/public/about/company",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                        ],
                        "properties": {
                            "title": {
                                "type": "string"
                            },
                            "summary": {
                                "type": "string"
                            },
                            "coverUrl": {
                                "type": "string"
                            },
                            "teamSize": {
                                "type": "string"
                            },
                            "updatedAt": {
                                "type": "string"
                            },
                            "contentHtml": {
                                "type": "string"
                            },
                            "foundedYear": {
                                "type": "string"
                            },
                            "customerCount": {
                                "type": "string"
                            },
                            "industryYears": {
                                "type": "integer",
                                "format": "int32"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "getCompany",
                "responseEnvelope": true
            },
            {
                "name": "修改公司介绍",
                "path": "/api/public/about/company",
                "method": "PUT",
                "transport": "HTTP",
                "parameters": [
                ],
                "requestBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                        ],
                        "properties": {
                            "title": {
                                "type": "string"
                            },
                            "summary": {
                                "type": "string"
                            },
                            "teamSize": {
                                "type": "string"
                            },
                            "contentHtml": {
                                "type": "string"
                            },
                            "coverFileId": {
                                "type": "integer",
                                "format": "int64"
                            },
                            "foundedYear": {
                                "type": "string"
                            },
                            "customerCount": {
                                "type": "string"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                        ],
                        "properties": {
                            "title": {
                                "type": "string"
                            },
                            "summary": {
                                "type": "string"
                            },
                            "coverUrl": {
                                "type": "string"
                            },
                            "teamSize": {
                                "type": "string"
                            },
                            "updatedAt": {
                                "type": "string"
                            },
                            "contentHtml": {
                                "type": "string"
                            },
                            "foundedYear": {
                                "type": "string"
                            },
                            "customerCount": {
                                "type": "string"
                            },
                            "industryYears": {
                                "type": "integer",
                                "format": "int32"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "updateCompany",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-12T20:00:00",
        "description": "公司介绍的公开查询与后台单例维护契约",
        "update_time": "2026-08-19T14:26:00",
        "contract_code": "companyProfile",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026081011202,
        "name": "新闻管理服务",
        "path": "/api/public/news",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "class_name": "AdminNewsService",
        "feature_id": -202608221200045,
        "operations": [
            {
                "name": "创建新闻",
                "path": "/api/public/news",
                "method": "POST",
                "transport": "HTTP",
                "parameters": [
                ],
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "newsRequest"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "newsDetailView"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "createNews",
                "responseEnvelope": true
            },
            {
                "name": "更新新闻",
                "path": "/api/public/news/{id}",
                "method": "PUT",
                "transport": "HTTP",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "PATH",
                        "required": true,
                        "description": "编号"
                    }
                ],
                "requestBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "newsRequest"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "newsDetailView"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": true,
                "operationCode": "updateNews",
                "responseEnvelope": true
            },
            {
                "name": "删除新闻",
                "path": "/api/public/news/{id}",
                "method": "DELETE",
                "transport": "HTTP",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "PATH",
                        "required": true,
                        "description": "编号"
                    }
                ],
                "requestBody": null,
                "responseBody": null,
                "authenticated": true,
                "operationCode": "deleteNews",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-12T15:00:00",
        "description": "需要身份与指定权限的新闻管理契约",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "adminNews",
        "agent_exposure": {
            "operations": {
            }
        }
    },
    {
        "id": -2026081011201,
        "name": "公开新闻服务",
        "path": "/api/public/news",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 5,
        "class_name": "PublicNewsService",
        "feature_id": -202608221200045,
        "operations": [
            {
                "name": "分页查询公开新闻",
                "path": "/api/public/news",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                    {
                        "name": "category",
                        "schema": {
                            "type": "string"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分类"
                    },
                    {
                        "name": "page",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "分页参数"
                    },
                    {
                        "name": "pageSize",
                        "schema": {
                            "type": "integer",
                            "format": "int32"
                        },
                        "location": "QUERY",
                        "required": false,
                        "description": "每页数量"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "type": "object",
                        "required": [
                            "total",
                            "list"
                        ],
                        "properties": {
                            "list": {
                                "type": "array",
                                "items": {
                                    "typeRef": {
                                        "dtoCode": "newsListView"
                                    }
                                }
                            },
                            "total": {
                                "type": "integer",
                                "format": "int64"
                            }
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "listPublicNews",
                "responseEnvelope": true
            },
            {
                "name": "查询公开新闻详情",
                "path": "/api/public/news/{id}",
                "method": "GET",
                "transport": "HTTP",
                "parameters": [
                    {
                        "name": "id",
                        "schema": {
                            "type": "integer",
                            "format": "int64"
                        },
                        "location": "PATH",
                        "required": true,
                        "description": "编号"
                    }
                ],
                "requestBody": null,
                "responseBody": {
                    "schema": {
                        "typeRef": {
                            "dtoCode": "newsDetailView"
                        }
                    },
                    "required": true,
                    "contentType": "application/json"
                },
                "authenticated": false,
                "operationCode": "getPublicNews",
                "responseEnvelope": true
            }
        ],
        "create_time": "2026-08-12T15:00:00",
        "description": "面向公开站点的匿名新闻查询契约",
        "update_time": "2026-08-25T12:17:00",
        "contract_code": "publicNews",
        "agent_exposure": {
            "operations": {
            }
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_route_binding
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_route_binding, $code_studio_baseline$
[
    {
        "id": -2026081512301,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "route_code": "site.addzero.biz.site.information.generated.SiteIndustryInformation",
        "create_time": "2026-08-15T12:00:00",
        "update_time": "2026-08-15T12:00:00",
        "route_config": {
            "path": "/site/information",
            "tree": null,
            "excel": null,
            "className": "SiteIndustryInformation",
            "aliasPaths": [],
            "fetchPaths": [
                "coverFile.id",
                "coverFile.url",
                "coverFile.name",
                "coverFile.type"
            ],
            "properties": [],
            "description": "行业动态。",
            "packageName": "site.addzero.biz.site.information",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "动态标题。",
                    "propertyName": "title",
                    "parameterName": "title"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "行业分类。",
                    "propertyName": "category",
                    "parameterName": "category"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "发布状态。",
                    "propertyName": "status",
                    "parameterName": "status"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否推荐。",
                    "propertyName": "featured",
                    "parameterName": "featured"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.information.generated.SiteIndustryInformation",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081509003,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "route_code": "site.addzero.biz.site.news.generated.SiteNews",
        "create_time": "2026-08-15T09:00:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/news",
            "tree": null,
            "excel": null,
            "className": "SiteNews",
            "aliasPaths": [],
            "fetchPaths": [
                "coverFile.id",
                "coverFile.url",
                "coverFile.name",
                "coverFile.type"
            ],
            "properties": [],
            "description": "站点新闻。",
            "packageName": "site.addzero.biz.site.news",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "新闻标题。",
                    "propertyName": "title",
                    "parameterName": "title"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "新闻分类。",
                    "propertyName": "category",
                    "parameterName": "category"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "新闻状态。",
                    "propertyName": "status",
                    "parameterName": "status"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.news.generated.SiteNews",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081509002,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "route_code": "site.addzero.biz.site.config.generated.SiteConfig",
        "create_time": "2026-08-15T09:00:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/config",
            "tree": null,
            "excel": null,
            "className": "SiteConfig",
            "aliasPaths": [],
            "fetchPaths": [
                "wechatQrFile.id",
                "wechatQrFile.url",
                "wechatQrFile.name",
                "wechatQrFile.type"
            ],
            "properties": [],
            "description": "站点配置。",
            "packageName": "site.addzero.biz.site.config",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "站点名称。",
                    "propertyName": "siteName",
                    "parameterName": "siteName"
                }
            ],
            "excludePaths": [],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.config.generated.SiteConfig",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081509001,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 3,
        "route_code": "site.addzero.biz.site.about.generated.CompanyProfile",
        "create_time": "2026-08-15T09:00:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/company-profile",
            "tree": null,
            "excel": null,
            "className": "CompanyProfile",
            "aliasPaths": [],
            "fetchPaths": [
                "coverFile.id",
                "coverFile.url",
                "coverFile.name",
                "coverFile.type"
            ],
            "properties": [],
            "description": "公司介绍。",
            "packageName": "site.addzero.biz.site.about",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "公司标题。",
                    "propertyName": "title",
                    "parameterName": "title"
                }
            ],
            "excludePaths": [],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.about.generated.CompanyProfile",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220210,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 5,
        "route_code": "site.addzero.biz.site.lead.generated.DemoBooking",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/demo-booking",
            "tree": null,
            "excel": null,
            "className": "DemoBooking",
            "aliasPaths": [],
            "fetchPaths": [],
            "properties": [],
            "description": "官网产品演示预约。",
            "packageName": "site.addzero.biz.site.lead",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "联系人姓名。",
                    "propertyName": "name",
                    "parameterName": "name"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "公司名称。",
                    "propertyName": "company",
                    "parameterName": "company"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "联系电话。",
                    "propertyName": "phone",
                    "parameterName": "phone"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "处理状态。",
                    "propertyName": "status",
                    "parameterName": "status"
                }
            ],
            "excludePaths": [
                "ip",
                "userAgent"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.lead.generated.DemoBooking",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220209,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 5,
        "route_code": "site.addzero.biz.site.lead.generated.ContactLead",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/contact-lead",
            "tree": null,
            "excel": null,
            "className": "ContactLead",
            "aliasPaths": [],
            "fetchPaths": [],
            "properties": [],
            "description": "官网联系咨询线索。",
            "packageName": "site.addzero.biz.site.lead",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "联系人姓名。",
                    "propertyName": "name",
                    "parameterName": "name"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "公司名称。",
                    "propertyName": "company",
                    "parameterName": "company"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "联系电话。",
                    "propertyName": "phone",
                    "parameterName": "phone"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "处理状态。",
                    "propertyName": "status",
                    "parameterName": "status"
                }
            ],
            "excludePaths": [
                "ip",
                "userAgent"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.lead.generated.ContactLead",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220208,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "route_code": "site.addzero.biz.site.recruitment.generated.SiteJob",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/job",
            "tree": null,
            "excel": null,
            "className": "SiteJob",
            "aliasPaths": [],
            "fetchPaths": [],
            "properties": [
                {
                    "name": "summary",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "职位摘要。",
                    "arrayItemType": null
                },
                {
                    "name": "responsibilities",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "岗位职责。",
                    "arrayItemType": null
                },
                {
                    "name": "requirements",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "职位要求。",
                    "arrayItemType": null
                },
                {
                    "name": "preferred",
                    "type": "string",
                    "format": null,
                    "required": false,
                    "description": "加分项。",
                    "arrayItemType": null
                }
            ],
            "description": "官网招聘职位。",
            "packageName": "site.addzero.biz.site.recruitment",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "职位名称。",
                    "propertyName": "title",
                    "parameterName": "title"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "所属部门。",
                    "propertyName": "department",
                    "parameterName": "department"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "工作地点。",
                    "propertyName": "location",
                    "parameterName": "location"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.recruitment.generated.SiteJob",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220207,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "route_code": "site.addzero.biz.site.content.generated.SiteSolution",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/solution",
            "tree": null,
            "excel": null,
            "className": "SiteSolution",
            "aliasPaths": [],
            "fetchPaths": [
                "coverFile.id",
                "coverFile.url",
                "coverFile.name",
                "coverFile.type"
            ],
            "properties": [],
            "description": "官网解决方案。",
            "packageName": "site.addzero.biz.site.content",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "解决方案名称。",
                    "propertyName": "name",
                    "parameterName": "name"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "解决方案分类。",
                    "propertyName": "category",
                    "parameterName": "category"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.content.generated.SiteSolution",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220206,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "route_code": "site.addzero.biz.site.content.generated.SiteProduct",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/product",
            "tree": null,
            "excel": null,
            "className": "SiteProduct",
            "aliasPaths": [],
            "fetchPaths": [
                "coverFile.id",
                "coverFile.url",
                "coverFile.name",
                "coverFile.type"
            ],
            "properties": [],
            "description": "官网产品。",
            "packageName": "site.addzero.biz.site.content",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "产品名称。",
                    "propertyName": "name",
                    "parameterName": "name"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "EQ",
                    "description": "产品分类。",
                    "propertyName": "category",
                    "parameterName": "category"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.content.generated.SiteProduct",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220204,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "route_code": "site.addzero.biz.site.about.generated.CompanyCertificate",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/company-certificate",
            "tree": null,
            "excel": null,
            "className": "CompanyCertificate",
            "aliasPaths": [],
            "fetchPaths": [
                "imageFile.id",
                "imageFile.url",
                "imageFile.name",
                "imageFile.type"
            ],
            "properties": [],
            "description": "公司资质证书。",
            "packageName": "site.addzero.biz.site.about",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "证书名称。",
                    "propertyName": "name",
                    "parameterName": "name"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.about.generated.CompanyCertificate",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220203,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 5,
        "route_code": "site.addzero.biz.site.about.generated.CompanyHistory",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-24T12:10:00",
        "route_config": {
            "path": "/site/company-history",
            "tree": null,
            "excel": null,
            "className": "CompanyHistory",
            "aliasPaths": [],
            "fetchPaths": [],
            "properties": [],
            "description": "公司发展历程。",
            "packageName": "site.addzero.biz.site.about",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "年份或阶段。",
                    "propertyName": "yearLabel",
                    "parameterName": "yearLabel"
                },
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "历程标题。",
                    "propertyName": "title",
                    "parameterName": "title"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "defaultOrders": [
                {
                    "direction": "ASC",
                    "propertyName": "sortOrder"
                },
                {
                    "direction": "DESC",
                    "propertyName": "id"
                }
            ],
            "qualifiedName": "site.addzero.biz.site.about.generated.CompanyHistory",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220202,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "route_code": "site.addzero.biz.site.home.generated.SitePartner",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/partner",
            "tree": null,
            "excel": null,
            "className": "SitePartner",
            "aliasPaths": [],
            "fetchPaths": [
                "logoFile.id",
                "logoFile.url",
                "logoFile.name",
                "logoFile.type"
            ],
            "properties": [],
            "description": "官网合作伙伴。",
            "packageName": "site.addzero.biz.site.home",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "合作伙伴名称。",
                    "propertyName": "name",
                    "parameterName": "name"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.home.generated.SitePartner",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    },
    {
        "id": -2026081220201,
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 6,
        "route_code": "site.addzero.biz.site.home.generated.SiteBanner",
        "create_time": "2026-08-12T20:20:00",
        "update_time": "2026-08-17T08:30:00",
        "route_config": {
            "path": "/site/banner",
            "tree": null,
            "excel": null,
            "className": "SiteBanner",
            "aliasPaths": [],
            "fetchPaths": [
                "imageFile.id",
                "imageFile.url",
                "imageFile.name",
                "imageFile.type"
            ],
            "properties": [],
            "description": "官网首页轮播图。",
            "packageName": "site.addzero.biz.site.home",
            "queryFields": [
                {
                    "type": "string",
                    "format": null,
                    "operator": "LIKE",
                    "description": "轮播图标题。",
                    "propertyName": "title",
                    "parameterName": "title"
                },
                {
                    "type": "boolean",
                    "format": null,
                    "operator": "EQ",
                    "description": "是否启用。",
                    "propertyName": "enabled",
                    "parameterName": "enabled"
                }
            ],
            "excludePaths": [
                "deletedAt"
            ],
            "authenticated": false,
            "qualifiedName": "site.addzero.biz.site.home.generated.SiteBanner",
            "customOperations": [],
            "enabledOperations": [
                "CREATE",
                "UPDATE",
                "DELETE",
                "DELETE_LIST",
                "GET",
                "PAGE"
            ]
        },
        "contributor_id": "${contributorId}"
    }
]
$code_studio_baseline$::jsonb);
