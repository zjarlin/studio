INSERT INTO lowcode_route_binding (
    id, create_time, route_code, target_module, status, version, route_config
)
VALUES
(
    -2026081220201,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.home.SiteBanner',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.home","qualifiedName":"site.addzero.biz.site.home.SiteBanner","className":"SiteBanner","description":"官网首页轮播图。","path":"/site/banner","aliasPaths":[],"permissionPrefix":"site:banner","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"title","parameterName":"title","operator":"LIKE","type":"string","format":null,"description":"轮播图标题。"},{"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220202,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.home.SitePartner',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.home","qualifiedName":"site.addzero.biz.site.home.SitePartner","className":"SitePartner","description":"官网合作伙伴。","path":"/site/partner","aliasPaths":[],"permissionPrefix":"site:partner","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"name","parameterName":"name","operator":"LIKE","type":"string","format":null,"description":"合作伙伴名称。"},{"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220203,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.about.CompanyHistory',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.about","qualifiedName":"site.addzero.biz.site.about.CompanyHistory","className":"CompanyHistory","description":"公司发展历程。","path":"/site/company-history","aliasPaths":[],"permissionPrefix":"site:history","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"yearLabel","parameterName":"yearLabel","operator":"LIKE","type":"string","format":null,"description":"年份或阶段。"},{"propertyName":"title","parameterName":"title","operator":"LIKE","type":"string","format":null,"description":"历程标题。"},{"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220204,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.about.CompanyCertificate',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.about","qualifiedName":"site.addzero.biz.site.about.CompanyCertificate","className":"CompanyCertificate","description":"公司资质证书。","path":"/site/company-certificate","aliasPaths":[],"permissionPrefix":"site:certificate","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"name","parameterName":"name","operator":"LIKE","type":"string","format":null,"description":"证书名称。"},{"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220205,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.attachment.SiteAttachment',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.attachment","qualifiedName":"site.addzero.biz.site.attachment.SiteAttachment","className":"SiteAttachment","description":"官网业务附件。","path":"/site/attachment","aliasPaths":[],"permissionPrefix":"site:attachment","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["GET","PAGE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"bizType","parameterName":"bizType","operator":"EQ","type":"string","format":null,"description":"关联业务类型。"},{"propertyName":"bizId","parameterName":"bizId","operator":"EQ","type":"integer","format":"int64","description":"关联业务主键。"},{"propertyName":"fileName","parameterName":"fileName","operator":"LIKE","type":"string","format":null,"description":"文件名。"},{"propertyName":"fileCategory","parameterName":"fileCategory","operator":"EQ","type":"string","format":null,"description":"文件分类。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220206,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.content.SiteProduct',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.content","qualifiedName":"site.addzero.biz.site.content.SiteProduct","className":"SiteProduct","description":"官网产品。","path":"/site/product","aliasPaths":[],"permissionPrefix":"site:product","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["GET","PAGE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"name","parameterName":"name","operator":"LIKE","type":"string","format":null,"description":"产品名称。"},{"propertyName":"category","parameterName":"category","operator":"EQ","type":"string","format":null,"description":"产品分类。"},{"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220207,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.content.SiteSolution',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.content","qualifiedName":"site.addzero.biz.site.content.SiteSolution","className":"SiteSolution","description":"官网解决方案。","path":"/site/solution","aliasPaths":[],"permissionPrefix":"site:solution","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["GET","PAGE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"name","parameterName":"name","operator":"LIKE","type":"string","format":null,"description":"解决方案名称。"},{"propertyName":"category","parameterName":"category","operator":"EQ","type":"string","format":null,"description":"解决方案分类。"},{"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220208,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.recruitment.SiteJob',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.recruitment","qualifiedName":"site.addzero.biz.site.recruitment.SiteJob","className":"SiteJob","description":"官网招聘职位。","path":"/site/job","aliasPaths":[],"permissionPrefix":"site:job","fetchPaths":[],"excludePaths":["deletedAt"],"enabledOperations":["GET","PAGE"],"tree":null,"excel":null,"properties":[{"name":"responsibilities","type":"string","format":null,"required":false,"description":"岗位职责。"},{"name":"requirements","type":"string","format":null,"required":false,"description":"职位要求。"},{"name":"preferred","type":"string","format":null,"required":false,"description":"加分项。"}],"queryFields":[{"propertyName":"title","parameterName":"title","operator":"LIKE","type":"string","format":null,"description":"职位名称。"},{"propertyName":"department","parameterName":"department","operator":"EQ","type":"string","format":null,"description":"所属部门。"},{"propertyName":"location","parameterName":"location","operator":"EQ","type":"string","format":null,"description":"工作地点。"},{"propertyName":"enabled","parameterName":"enabled","operator":"EQ","type":"boolean","format":null,"description":"是否启用。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220209,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.lead.ContactLead',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.lead","qualifiedName":"site.addzero.biz.site.lead.ContactLead","className":"ContactLead","description":"官网联系咨询线索。","path":"/site/contact-lead","aliasPaths":[],"permissionPrefix":"site:lead","fetchPaths":[],"excludePaths":["ip","userAgent"],"enabledOperations":["GET","PAGE","UPDATE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"name","parameterName":"name","operator":"LIKE","type":"string","format":null,"description":"联系人姓名。"},{"propertyName":"company","parameterName":"company","operator":"LIKE","type":"string","format":null,"description":"公司名称。"},{"propertyName":"phone","parameterName":"phone","operator":"LIKE","type":"string","format":null,"description":"联系电话。"},{"propertyName":"status","parameterName":"status","operator":"EQ","type":"string","format":null,"description":"处理状态。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220210,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.lead.DemoBooking',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.lead","qualifiedName":"site.addzero.biz.site.lead.DemoBooking","className":"DemoBooking","description":"官网产品演示预约。","path":"/site/demo-booking","aliasPaths":[],"permissionPrefix":"site:demo","fetchPaths":[],"excludePaths":["ip","userAgent"],"enabledOperations":["GET","PAGE","UPDATE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"name","parameterName":"name","operator":"LIKE","type":"string","format":null,"description":"联系人姓名。"},{"propertyName":"company","parameterName":"company","operator":"LIKE","type":"string","format":null,"description":"公司名称。"},{"propertyName":"phone","parameterName":"phone","operator":"LIKE","type":"string","format":null,"description":"联系电话。"},{"propertyName":"status","parameterName":"status","operator":"EQ","type":"string","format":null,"description":"处理状态。"}],"customOperations":[]} $json$::JSONB
),
(
    -2026081220211,
    TIMESTAMP '2026-08-12 20:20:00',
    'site.addzero.biz.site.recruitment.JobApplication',
    ':lib:biz:offcial',
    1,
    1,
    $json$ {"packageName":"site.addzero.biz.site.recruitment","qualifiedName":"site.addzero.biz.site.recruitment.JobApplication","className":"JobApplication","description":"官网求职申请。","path":"/site/job-application","aliasPaths":[],"permissionPrefix":"site:application","fetchPaths":[],"excludePaths":["ip","userAgent","resumeObjectName"],"enabledOperations":["GET","PAGE","UPDATE"],"tree":null,"excel":null,"properties":[],"queryFields":[{"propertyName":"jobId","parameterName":"jobId","operator":"EQ","type":"integer","format":"int64","description":"应聘职位主键。"},{"propertyName":"name","parameterName":"name","operator":"LIKE","type":"string","format":null,"description":"应聘人姓名。"},{"propertyName":"phone","parameterName":"phone","operator":"LIKE","type":"string","format":null,"description":"联系电话。"},{"propertyName":"status","parameterName":"status","operator":"EQ","type":"string","format":null,"description":"处理状态。"}],"customOperations":[]} $json$::JSONB
)
ON CONFLICT (route_code) DO UPDATE SET
    update_time = TIMESTAMP '2026-08-12 20:20:00',
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    route_config = EXCLUDED.route_config;
