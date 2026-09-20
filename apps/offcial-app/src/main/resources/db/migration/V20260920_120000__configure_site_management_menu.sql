UPDATE "system_menu"
SET "status" = 0,
    "update_time" = CURRENT_TIMESTAMP
WHERE "status" <> 0;

INSERT INTO "system_menu" (
    "create_time",
    "update_time",
    "id",
    "updater",
    "creator",
    "name",
    "permission",
    "type",
    "sort",
    "parent_id",
    "path",
    "icon",
    "component",
    "component_name",
    "status",
    "visible",
    "keep_alive",
    "always_show"
)
VALUES
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960000, 1, 1, '官网管理', NULL, 1, 1, NULL, 'site',
     'ep:monitor', '', 'SiteManagement', 1, TRUE, TRUE, TRUE),
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960001, 1, 1, '首页管理',
     E'GET:/site/banner/**\nPOST:/site/banner/**\nPUT:/site/banner/**\nDELETE:/site/banner/**\nGET:/site/partner/**\nPOST:/site/partner/**\nPUT:/site/partner/**\nDELETE:/site/partner/**\nGET:/site/config/**\nPOST:/site/config/**\nPUT:/site/config/**\nDELETE:/site/config/**',
     2, 1, 960000, 'home', 'ep:home-filled', 'site/home/index', 'SiteHome', 1, TRUE, TRUE, TRUE),
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960002, 1, 1, '产品管理',
     E'GET:/site/product/**\nPOST:/site/product/**\nPUT:/site/product/**\nDELETE:/site/product/**',
     2, 2, 960000, 'product', 'ep:goods', 'site/product/index', 'SiteProduct', 1, TRUE, TRUE, TRUE),
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960003, 1, 1, '解决方案',
     E'GET:/site/solution/**\nPOST:/site/solution/**\nPUT:/site/solution/**\nDELETE:/site/solution/**',
     2, 3, 960000, 'solution', 'ep:connection', 'site/solution/index', 'SiteSolution', 1, TRUE, TRUE, TRUE),
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960004, 1, 1, '公司新闻',
     E'GET:/site/news/**\nPOST:/site/news/**\nPUT:/site/news/**\nDELETE:/site/news/**',
     2, 4, 960000, 'company-news', 'ep:document', 'site/news/company/index', 'SiteCompanyNews', 1, TRUE, TRUE, TRUE),
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960005, 1, 1, '行业资讯',
     E'GET:/site/information/**\nPOST:/site/information/**\nPUT:/site/information/**\nDELETE:/site/information/**',
     2, 5, 960000, 'industry-news', 'ep:data-analysis', 'site/news/industry/index', 'SiteIndustryNews', 1, TRUE, TRUE, TRUE),
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960006, 1, 1, '关于我们',
     E'GET:/site/company-profile/**\nPOST:/site/company-profile/**\nPUT:/site/company-profile/**\nDELETE:/site/company-profile/**\nGET:/site/company-history/**\nPOST:/site/company-history/**\nPUT:/site/company-history/**\nDELETE:/site/company-history/**\nGET:/site/company-certificate/**\nPOST:/site/company-certificate/**\nPUT:/site/company-certificate/**\nDELETE:/site/company-certificate/**\nGET:/site/job/**\nPOST:/site/job/**\nPUT:/site/job/**\nDELETE:/site/job/**',
     2, 6, 960000, 'about', 'ep:office-building', 'site/about/index', 'SiteAbout', 1, TRUE, TRUE, TRUE),
    (CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 960007, 1, 1, '线索管理',
     E'GET:/site/contact-lead/**\nPOST:/site/contact-lead/**\nPUT:/site/contact-lead/**\nDELETE:/site/contact-lead/**\nGET:/site/demo-booking/**\nPOST:/site/demo-booking/**\nPUT:/site/demo-booking/**\nDELETE:/site/demo-booking/**',
     2, 7, 960000, 'leads', 'ep:message', 'site/leads/index', 'SiteLeads', 1, TRUE, TRUE, TRUE)
ON CONFLICT ("id") DO UPDATE
SET "update_time" = EXCLUDED."update_time",
    "name" = EXCLUDED."name",
    "permission" = EXCLUDED."permission",
    "type" = EXCLUDED."type",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "path" = EXCLUDED."path",
    "icon" = EXCLUDED."icon",
    "component" = EXCLUDED."component",
    "component_name" = EXCLUDED."component_name",
    "status" = EXCLUDED."status",
    "visible" = EXCLUDED."visible",
    "keep_alive" = EXCLUDED."keep_alive",
    "always_show" = EXCLUDED."always_show";

INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT 1, menu_id
FROM unnest(ARRAY[960000, 960001, 960002, 960003, 960004, 960005, 960006, 960007]::BIGINT[]) AS menu_id
ON CONFLICT DO NOTHING;
