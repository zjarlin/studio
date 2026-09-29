WITH model_text(model_code, name, remark) AS (
    VALUES
      ('siteBanner', '首页轮播图', '由版本化元数据生成首页轮播图实体与后台 CRUD 接口。'),
      ('sitePartner', '合作伙伴', '由版本化元数据生成合作伙伴实体与后台 CRUD 接口。'),
      ('companyProfile', '公司简介', '由版本化元数据生成公司简介实体。'),
      ('companyHistory', '公司发展历程', '由版本化元数据生成公司发展历程实体与后台 CRUD 接口。'),
      ('companyCertificate', '公司资质证书', '由版本化元数据生成公司资质证书实体与后台 CRUD 接口。'),
      ('siteProduct', '官网产品', '由版本化元数据生成官网产品实体与后台查询接口。'),
      ('siteSolution', '官网解决方案', '由版本化元数据生成官网解决方案实体与后台查询接口。'),
      ('siteJob', '招聘职位', '由版本化元数据生成招聘职位实体与后台查询接口。'),
      ('contactLead', '联系咨询线索', '由版本化元数据生成联系咨询线索实体与后台处理接口。'),
      ('demoBooking', '产品演示预约', '由版本化元数据生成产品演示预约实体与后台处理接口。'),
      ('siteConfig', '官网配置', '由版本化元数据生成官网单例配置实体。')
)
UPDATE lowcode_model model
SET name = model_text.name,
    remark = model_text.remark,
    update_time = TIMESTAMP '2026-08-13 12:50:00',
    version = version + 1
FROM model_text
WHERE model.model_code = model_text.model_code;

WITH field_text(model_code, field_code, label, remark) AS (
    VALUES
      ('siteBanner','title','轮播图标题',NULL),
      ('siteBanner','subtitle','轮播图副标题',NULL),
      ('siteBanner','linkUrl','跳转地址','轮播图点击后的跳转地址。'),
      ('siteBanner','sortOrder','展示顺序','数值越小越靠前。'),
      ('siteBanner','enabled','是否启用',NULL),
      ('sitePartner','name','合作伙伴名称',NULL),
      ('sitePartner','linkUrl','合作伙伴链接',NULL),
      ('sitePartner','sortOrder','展示顺序','数值越小越靠前。'),
      ('sitePartner','enabled','是否启用',NULL),
      ('companyProfile','title','公司简介标题',NULL),
      ('companyProfile','summary','公司简介摘要',NULL),
      ('companyProfile','contentHtml','公司简介正文','HTML 格式的公司简介正文。'),
      ('companyProfile','foundedYear','成立年份','用于计算行业年限。'),
      ('companyProfile','customerCount','客户数量',NULL),
      ('companyProfile','teamSize','团队规模',NULL),
      ('companyHistory','yearLabel','年份或阶段',NULL),
      ('companyHistory','title','历程标题',NULL),
      ('companyHistory','description','历程说明',NULL),
      ('companyHistory','sortOrder','展示顺序','数值越小越靠前。'),
      ('companyHistory','enabled','是否启用',NULL),
      ('companyCertificate','name','证书名称',NULL),
      ('companyCertificate','description','证书说明',NULL),
      ('companyCertificate','sortOrder','展示顺序','数值越小越靠前。'),
      ('companyCertificate','enabled','是否启用',NULL),
      ('siteJob','title','职位名称',NULL),
      ('siteJob','department','所属部门',NULL),
      ('siteJob','location','工作地点',NULL),
      ('siteJob','education','学历要求',NULL),
      ('siteJob','employmentType','用工类型',NULL),
      ('siteJob','recruitmentRequirements','招聘说明','结构化招聘说明，可包含多组岗位概述、职责、要求和加分项。'),
      ('siteJob','detailHtml','职位详情','HTML 格式的职位详情。'),
      ('siteJob','sortOrder','展示顺序','数值越小越靠前。'),
      ('siteJob','enabled','是否启用',NULL),
      ('contactLead','name','联系人姓名',NULL),
      ('contactLead','company','公司名称',NULL),
      ('contactLead','phone','联系电话',NULL),
      ('contactLead','email','电子邮箱',NULL),
      ('contactLead','message','咨询内容',NULL),
      ('contactLead','source','线索来源',NULL),
      ('contactLead','ip','来源 IP',NULL),
      ('contactLead','userAgent','客户端标识',NULL),
      ('contactLead','status','处理状态',NULL),
      ('contactLead','remark','处理备注',NULL),
      ('demoBooking','name','联系人姓名',NULL),
      ('demoBooking','company','公司名称',NULL),
      ('demoBooking','phone','联系电话',NULL),
      ('demoBooking','email','电子邮箱',NULL),
      ('demoBooking','preferredDate','期望日期',NULL),
      ('demoBooking','preferredWindow','期望时间段',NULL),
      ('demoBooking','topic','演示主题',NULL),
      ('demoBooking','message','预约说明',NULL),
      ('demoBooking','source','预约来源',NULL),
      ('demoBooking','ip','来源 IP',NULL),
      ('demoBooking','userAgent','客户端标识',NULL),
      ('demoBooking','status','处理状态',NULL),
      ('demoBooking','remark','处理备注',NULL),
      ('siteConfig','siteName','站点名称',NULL),
      ('siteConfig','phone','联系电话',NULL),
      ('siteConfig','email','联系邮箱',NULL),
      ('siteConfig','address','联系地址',NULL),
      ('siteConfig','icpNo','ICP备案号',NULL),
      ('siteConfig','publicSecurityNo','公安备案号',NULL),
      ('siteConfig','copyrightText','版权信息',NULL)
)
UPDATE lowcode_field field
SET label = field_text.label,
    remark = field_text.remark,
    update_time = TIMESTAMP '2026-08-13 12:50:00'
FROM field_text
JOIN lowcode_model model ON model.model_code = field_text.model_code
WHERE field.model_id = model.id
  AND field.field_code = field_text.field_code;

WITH relation_text(model_code, relation_code, label) AS (
    VALUES
      ('siteBanner', 'imageFile', '轮播图片文件'),
      ('sitePartner', 'logoFile', '合作伙伴 Logo 文件'),
      ('companyProfile', 'coverFile', '公司封面文件'),
      ('companyCertificate', 'imageFile', '证书图片文件'),
      ('siteConfig', 'wechatQrFile', '微信二维码文件')
)
UPDATE lowcode_relation relation
SET label = relation_text.label,
    update_time = TIMESTAMP '2026-08-13 12:50:00'
FROM relation_text
JOIN lowcode_model model ON model.model_code = relation_text.model_code
WHERE relation.model_id = model.id
  AND relation.relation_code = relation_text.relation_code;

WITH inherited_text(property_name, description) AS (
    VALUES
      ('id', '主键'),
      ('createdAt', '创建时间'),
      ('updatedAt', '更新时间'),
      ('deletedAt', '软删除时间'),
      ('name', '内容名称'),
      ('category', '内容分类'),
      ('summary', '内容摘要'),
      ('coverFileId', '封面文件主键'),
      ('detailHtml', 'HTML 格式的详情正文'),
      ('sortOrder', '展示顺序，数值越小越靠前'),
      ('enabled', '是否启用')
), localized AS (
    SELECT model.id,
           jsonb_set(
               model.entity_config,
               '{inheritedProperties}',
               COALESCE((
                   SELECT jsonb_agg(
                       CASE
                           WHEN inherited_text.description IS NULL THEN property
                           ELSE jsonb_set(property, '{description}', to_jsonb(inherited_text.description))
                       END
                       ORDER BY property_order
                   )
                   FROM jsonb_array_elements(model.entity_config -> 'inheritedProperties')
                        WITH ORDINALITY AS inherited(property, property_order)
                   LEFT JOIN inherited_text ON inherited_text.property_name = inherited.property ->> 'name'
               ), '[]'::jsonb)
           ) AS entity_config
    FROM lowcode_model model
    WHERE model.model_code IN (
        'siteBanner', 'sitePartner', 'companyProfile', 'companyHistory', 'companyCertificate',
        'siteProduct', 'siteSolution', 'siteJob', 'contactLead', 'demoBooking', 'siteConfig'
    )
)
UPDATE lowcode_model model
SET entity_config = localized.entity_config,
    update_time = TIMESTAMP '2026-08-13 12:50:00'
FROM localized
WHERE model.id = localized.id;
