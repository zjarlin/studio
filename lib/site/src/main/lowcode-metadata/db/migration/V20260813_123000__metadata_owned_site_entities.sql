WITH model_data(
    id, model_code, name, package_name, class_name, table_name, super_type, inherited_properties
) AS (
    VALUES
        (-2026081312301, 'siteBanner', 'Site banner', 'site.addzero.biz.site.home', 'SiteBanner', 'cms_banner',
         'site.addzero.biz.site.common.SoftDeletableSiteRecord', 'soft'),
        (-2026081312302, 'sitePartner', 'Site partner', 'site.addzero.biz.site.home', 'SitePartner', 'cms_partner',
         'site.addzero.biz.site.common.SoftDeletableSiteRecord', 'soft'),
        (-2026081312303, 'companyProfile', 'Company profile', 'site.addzero.biz.site.about', 'CompanyProfile', 'cms_company_profile',
         'site.addzero.biz.site.common.SiteRecord', 'audit'),
        (-2026081312304, 'companyHistory', 'Company history', 'site.addzero.biz.site.about', 'CompanyHistory', 'cms_history',
         'site.addzero.biz.site.common.SoftDeletableSiteRecord', 'soft'),
        (-2026081312305, 'companyCertificate', 'Company certificate', 'site.addzero.biz.site.about', 'CompanyCertificate', 'cms_certificate',
         'site.addzero.biz.site.common.SoftDeletableSiteRecord', 'soft'),
        (-2026081312306, 'siteProduct', 'Site product', 'site.addzero.biz.site.content', 'SiteProduct', 'cms_product',
         'site.addzero.biz.site.content.RichContent', 'rich'),
        (-2026081312307, 'siteSolution', 'Site solution', 'site.addzero.biz.site.content', 'SiteSolution', 'cms_solution',
         'site.addzero.biz.site.content.RichContent', 'rich'),
        (-2026081312308, 'siteJob', 'Site job', 'site.addzero.biz.site.recruitment', 'SiteJob', 'biz_job',
         'site.addzero.biz.site.common.SoftDeletableSiteRecord', 'soft'),
        (-2026081312309, 'contactLead', 'Contact lead', 'site.addzero.biz.site.lead', 'ContactLead', 'biz_contact_lead',
         'site.addzero.biz.site.common.SiteRecord', 'audit'),
        (-2026081312310, 'demoBooking', 'Demo booking', 'site.addzero.biz.site.lead', 'DemoBooking', 'biz_demo_booking',
         'site.addzero.biz.site.common.SiteRecord', 'audit'),
        (-2026081312311, 'siteConfig', 'Site configuration', 'site.addzero.biz.site.config', 'SiteConfig', 'cms_site_config',
         'site.addzero.biz.site.common.SiteRecord', 'audit')
), resolved AS (
    SELECT *, CASE inherited_properties
        WHEN 'audit' THEN $json$[
          {"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true},
          {"name":"createdAt","kotlinType":"java.time.LocalDateTime","dbColumn":"created_at","required":true,"id":false},
          {"name":"updatedAt","kotlinType":"java.time.LocalDateTime","dbColumn":"updated_at","required":true,"id":false}
        ]$json$::jsonb
        WHEN 'soft' THEN $json$[
          {"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true},
          {"name":"createdAt","kotlinType":"java.time.LocalDateTime","dbColumn":"created_at","required":true,"id":false},
          {"name":"updatedAt","kotlinType":"java.time.LocalDateTime","dbColumn":"updated_at","required":true,"id":false},
          {"name":"deletedAt","kotlinType":"java.time.LocalDateTime","dbColumn":"deleted_at","required":false,"id":false}
        ]$json$::jsonb
        ELSE $json$[
          {"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true},
          {"name":"createdAt","kotlinType":"java.time.LocalDateTime","dbColumn":"created_at","required":true,"id":false},
          {"name":"updatedAt","kotlinType":"java.time.LocalDateTime","dbColumn":"updated_at","required":true,"id":false},
          {"name":"deletedAt","kotlinType":"java.time.LocalDateTime","dbColumn":"deleted_at","required":false,"id":false},
          {"name":"name","kotlinType":"String","dbColumn":"name","required":true,"id":false},
          {"name":"category","kotlinType":"String","dbColumn":"category","required":false,"id":false},
          {"name":"summary","kotlinType":"String","dbColumn":"summary","required":false,"id":false},
          {"name":"coverFileId","kotlinType":"Long","dbColumn":"cover_file_id","required":false,"id":false},
          {"name":"detailHtml","kotlinType":"String","dbColumn":"detail_html","required":false,"id":false},
          {"name":"sortOrder","kotlinType":"Int","dbColumn":"sort_order","required":true,"id":false},
          {"name":"enabled","kotlinType":"Boolean","dbColumn":"enabled","required":true,"id":false}
        ]$json$::jsonb
    END AS inherited_json
    FROM model_data
)
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, dto_definitions, route_config, remark
)
SELECT
    id, TIMESTAMP '2026-08-13 12:30:00', TIMESTAMP '2026-08-13 12:30:00',
    model_code, name, package_name, class_name, table_name, 'ENTITY', 1, 1,
    ':lib:biz:offcial',
    jsonb_build_object(
        'baseMode', 'INHERITED',
        'superTypes', jsonb_build_array(super_type),
        'inheritedProperties', inherited_json,
        'microServiceName', NULL
    ),
    '[]'::jsonb, NULL,
    'Entity source is generated from versioned lowcode metadata.'
FROM resolved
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
    remark = EXCLUDED.remark;

WITH field_data(model_code, order_no, field_code, label, kotlin_type, db_column, required, form_control) AS (
    VALUES
      ('siteBanner',1,'title','Title','String','title',true,''),
      ('siteBanner',2,'subtitle','Subtitle','String','subtitle',false,''),
      ('siteBanner',3,'linkUrl','Link URL','String','link_url',false,''),
      ('siteBanner',4,'sortOrder','Sort order','Int','sort_order',true,''),
      ('siteBanner',5,'enabled','Enabled','Boolean','enabled',true,''),
      ('sitePartner',1,'name','Name','String','name',true,''),
      ('sitePartner',2,'linkUrl','Link URL','String','link_url',false,''),
      ('sitePartner',3,'sortOrder','Sort order','Int','sort_order',true,''),
      ('sitePartner',4,'enabled','Enabled','Boolean','enabled',true,''),
      ('companyProfile',1,'title','Title','String','title',false,''),
      ('companyProfile',2,'summary','Summary','String','summary',false,''),
      ('companyProfile',3,'contentHtml','Content HTML','String','content_html',false,''),
      ('companyProfile',4,'foundedYear','Founded year','String','founded_year',false,''),
      ('companyProfile',5,'customerCount','Customer count','String','customer_count',false,''),
      ('companyProfile',6,'teamSize','Team size','String','team_size',false,''),
      ('companyHistory',1,'yearLabel','Year label','String','year_label',true,''),
      ('companyHistory',2,'title','Title','String','title',false,''),
      ('companyHistory',3,'description','Description','String','description',false,''),
      ('companyHistory',4,'sortOrder','Sort order','Int','sort_order',true,''),
      ('companyHistory',5,'enabled','Enabled','Boolean','enabled',true,''),
      ('companyCertificate',1,'name','Name','String','name',true,''),
      ('companyCertificate',2,'description','Description','String','description',false,''),
      ('companyCertificate',3,'sortOrder','Sort order','Int','sort_order',true,''),
      ('companyCertificate',4,'enabled','Enabled','Boolean','enabled',true,''),
      ('siteJob',1,'title','Title','String','title',true,''),
      ('siteJob',2,'department','Department','String','department',false,''),
      ('siteJob',3,'location','Location','String','location',false,''),
      ('siteJob',4,'education','Education','String','education',false,''),
      ('siteJob',5,'employmentType','Employment type','String','employment_type',false,''),
      ('siteJob',6,'recruitmentRequirements','Recruitment requirements','List<site.addzero.biz.site.recruitment.RecruitmentRequirement>','recruitment_requirements',true,'textarea'),
      ('siteJob',7,'detailHtml','Detail HTML','String','detail_html',false,''),
      ('siteJob',8,'sortOrder','Sort order','Int','sort_order',true,''),
      ('siteJob',9,'enabled','Enabled','Boolean','enabled',true,''),
      ('contactLead',1,'name','Name','String','name',true,''),
      ('contactLead',2,'company','Company','String','company',true,''),
      ('contactLead',3,'phone','Phone','String','phone',true,''),
      ('contactLead',4,'email','Email','String','email',false,''),
      ('contactLead',5,'message','Message','String','message',false,''),
      ('contactLead',6,'source','Source','String','source',true,''),
      ('contactLead',7,'ip','IP address','String','ip',false,''),
      ('contactLead',8,'userAgent','User agent','String','user_agent',false,''),
      ('contactLead',9,'status','Status','String','status',true,''),
      ('contactLead',10,'remark','Remark','String','remark',false,''),
      ('demoBooking',1,'name','Name','String','name',true,''),
      ('demoBooking',2,'company','Company','String','company',true,''),
      ('demoBooking',3,'phone','Phone','String','phone',true,''),
      ('demoBooking',4,'email','Email','String','email',false,''),
      ('demoBooking',5,'preferredDate','Preferred date','java.time.LocalDate','preferred_date',false,''),
      ('demoBooking',6,'preferredWindow','Preferred window','String','preferred_window',false,''),
      ('demoBooking',7,'topic','Topic','String','topic',false,''),
      ('demoBooking',8,'message','Message','String','message',false,''),
      ('demoBooking',9,'source','Source','String','source',true,''),
      ('demoBooking',10,'ip','IP address','String','ip',false,''),
      ('demoBooking',11,'userAgent','User agent','String','user_agent',false,''),
      ('demoBooking',12,'status','Status','String','status',true,''),
      ('demoBooking',13,'remark','Remark','String','remark',false,''),
      ('siteConfig',1,'siteName','Site name','String','site_name',false,''),
      ('siteConfig',2,'phone','Phone','String','phone',false,''),
      ('siteConfig',3,'email','Email','String','email',false,''),
      ('siteConfig',4,'address','Address','String','address',false,''),
      ('siteConfig',5,'icpNo','ICP number','String','icp_no',false,''),
      ('siteConfig',6,'publicSecurityNo','Public security number','String','public_security_no',false,''),
      ('siteConfig',7,'copyrightText','Copyright text','String','copyright_text',false,'')
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized
)
SELECT
    -2026081313000 - row_number() OVER (ORDER BY model.id, field_data.order_no),
    TIMESTAMP '2026-08-13 12:30:00', TIMESTAMP '2026-08-13 12:30:00',
    model.id, field_data.order_no, field_data.field_code, field_data.label, field_data.kotlin_type,
    field_data.db_column, field_data.required, true, true,
    CASE
        WHEN field_data.field_code = 'enabled' THEN 'switch'
        WHEN field_data.field_code = 'sortOrder' THEN 'number'
        WHEN field_data.field_code = 'preferredDate' THEN 'date'
        WHEN field_data.field_code IN (
            'summary', 'contentHtml', 'description', 'responsibilities', 'requirements',
            'preferred', 'detailHtml', 'message', 'remark', 'copyrightText'
        ) THEN 'textarea'
        ELSE 'input'
    END,
    field_data.field_code = 'recruitmentRequirements'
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
    serialized = EXCLUDED.serialized;

WITH relation_data(model_code, order_no, relation_code, label, join_column) AS (
    VALUES
      ('siteBanner', 10, 'imageFile', 'Image file', 'image_file_id'),
      ('sitePartner', 10, 'logoFile', 'Logo file', 'logo_file_id'),
      ('companyProfile', 10, 'coverFile', 'Cover file', 'cover_file_id'),
      ('companyCertificate', 10, 'imageFile', 'Image file', 'image_file_id'),
      ('siteConfig', 10, 'wechatQrFile', 'WeChat QR file', 'wechat_qr_file_id')
)
INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, required, list_visible, form_visible
)
SELECT
    -2026081314000 - row_number() OVER (ORDER BY source.id),
    TIMESTAMP '2026-08-13 12:30:00', TIMESTAMP '2026-08-13 12:30:00',
    source.id, relation_data.order_no, relation_data.relation_code, relation_data.label, 'MANY_TO_ONE',
    target.id, relation_data.join_column, false, true, true
FROM relation_data
JOIN lowcode_model source ON source.model_code = relation_data.model_code
JOIN lowcode_model target ON target.model_code = 'storedFile'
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

UPDATE lowcode_route_binding binding
SET route_code = replace(binding.route_code, binding.route_config ->> 'qualifiedName',
                         (binding.route_config ->> 'packageName') || '.generated.' || (binding.route_config ->> 'className')),
    route_config = jsonb_set(
        binding.route_config,
        '{qualifiedName}',
        to_jsonb((binding.route_config ->> 'packageName') || '.generated.' || (binding.route_config ->> 'className'))
    ),
    update_time = TIMESTAMP '2026-08-13 12:30:00',
    version = version + 1
WHERE binding.target_module = ':lib:biz:offcial'
  AND binding.route_config ->> 'className' IN (
      'SiteBanner', 'SitePartner', 'CompanyHistory', 'CompanyCertificate',
      'SiteProduct', 'SiteSolution', 'SiteJob', 'ContactLead', 'DemoBooking'
  );
