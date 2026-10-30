import type {
  SiteFieldSpec,
  SiteOption,
  SiteResourceSpec,
} from "../types/site";

export const publishStatusOptions: SiteOption[] = [
  { label: "已发布", value: "PUBLISHED", type: "success" },
  { label: "草稿", value: "DRAFT", type: "info" },
];

export const leadStatusOptions: SiteOption[] = [
  { label: "新提交", value: "NEW", type: "warning" },
  { label: "已联系", value: "CONTACTED", type: "primary" },
  { label: "已关闭", value: "CLOSED", type: "success" },
  { label: "无效", value: "INVALID", type: "info" },
];

const enabledOptions: SiteOption[] = [
  { label: "启用", value: true, type: "success" },
  { label: "停用", value: false, type: "info" },
];

const enabledSearchField: SiteFieldSpec = {
  key: "enabled",
  label: "展示状态",
  kind: "select",
  options: enabledOptions,
  placeholder: "全部状态",
};

const sortOrderField: SiteFieldSpec = {
  key: "sortOrder",
  label: "展示顺序",
  kind: "number",
  required: true,
  min: 0,
};

const enabledField: SiteFieldSpec = {
  key: "enabled",
  label: "启用展示",
  kind: "boolean",
  required: true,
};

const fileIdField = (key: string, label: string): SiteFieldSpec => ({
  key,
  label,
  kind: "file-id",
  help: "支持 JPG、PNG、GIF 和 WebP，单张不超过 5 MB",
});

const commonContentFields = (nameLabel: string): SiteFieldSpec[] => [
  {
    key: "name",
    label: nameLabel,
    kind: "text",
    required: true,
    maxLength: 128,
  },
  {
    key: "category",
    label: "内容分类",
    kind: "text",
    maxLength: 64,
  },
  {
    key: "summary",
    label: "内容摘要",
    kind: "textarea",
    maxLength: 512,
    rows: 3,
    span: 24,
  },
  fileIdField("coverFileId", "封面"),
  {
    key: "detailHtml",
    label: "详情 HTML",
    kind: "textarea",
    rows: 10,
    span: 24,
    placeholder: "请输入经过审核的 HTML 内容",
  },
  sortOrderField,
  enabledField,
];

const contentResource = (
  key: string,
  label: string,
  itemLabel: string,
  path: string,
): SiteResourceSpec => ({
  key,
  label,
  path,
  itemLabel,
  fields: commonContentFields(`${itemLabel}名称`),
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "name", label: `${itemLabel}名称`, minWidth: 180 },
    { key: "category", label: "分类", minWidth: 120 },
    { key: "coverFileId", label: "封面", kind: "file-id", width: 90 },
    { key: "sortOrder", label: "顺序", width: 80 },
    {
      key: "enabled",
      label: "状态",
      kind: "boolean",
      width: 90,
      options: enabledOptions,
    },
    { key: "updateTime", label: "更新时间", kind: "date", width: 180 },
  ],
  searchFields: [
    { key: "name", label: `${itemLabel}名称`, kind: "text" },
    { key: "category", label: "内容分类", kind: "text" },
    enabledSearchField,
  ],
  defaults: {
    sortOrder: 0,
    enabled: true,
  },
});

const commonNewsFields = (titleLabel: string): SiteFieldSpec[] => [
  {
    key: "title",
    label: titleLabel,
    kind: "text",
    required: true,
    maxLength: 180,
    span: 24,
  },
  {
    key: "category",
    label: "内容分类",
    kind: "text",
    maxLength: 64,
  },
  {
    key: "author",
    label: "作者",
    kind: "text",
    maxLength: 64,
  },
  {
    key: "summary",
    label: "内容摘要",
    kind: "textarea",
    maxLength: 512,
    rows: 3,
    span: 24,
  },
  fileIdField("coverFileId", "封面"),
  {
    key: "publishedAt",
    label: "发布时间",
    kind: "datetime",
  },
  {
    key: "status",
    label: "发布状态",
    kind: "select",
    required: true,
    options: publishStatusOptions,
  },
  sortOrderField,
  enabledField,
  {
    key: "contentHtml",
    label: "正文 HTML",
    kind: "textarea",
    rows: 12,
    span: 24,
    placeholder: "请输入经过审核的 HTML 内容",
  },
];

const newsColumns = [
  { key: "id", label: "编号", width: 90 },
  { key: "title", label: "标题", minWidth: 220 },
  { key: "category", label: "分类", minWidth: 110 },
  { key: "author", label: "作者", minWidth: 100 },
  {
    key: "status",
    label: "发布状态",
    kind: "status" as const,
    width: 100,
    options: publishStatusOptions,
  },
  {
    key: "enabled",
    label: "展示",
    kind: "boolean" as const,
    width: 80,
    options: enabledOptions,
  },
  { key: "publishedAt", label: "发布时间", kind: "date" as const, width: 180 },
];

const contactFields = (companyRequired: boolean): SiteFieldSpec[] => [
  { key: "name", label: "联系人", kind: "text", required: true, maxLength: 64 },
  {
    key: "company",
    label: "公司名称",
    kind: "text",
    required: companyRequired,
    maxLength: 128,
  },
  {
    key: "phone",
    label: "联系电话",
    kind: "text",
    required: true,
    maxLength: 32,
  },
  { key: "email", label: "电子邮箱", kind: "text", maxLength: 128 },
  {
    key: "source",
    label: "线索来源",
    kind: "text",
    required: true,
    maxLength: 64,
  },
  {
    key: "status",
    label: "处理状态",
    kind: "select",
    required: true,
    options: leadStatusOptions,
  },
  { key: "message", label: "咨询内容", kind: "textarea", rows: 5, span: 24 },
  {
    key: "remark",
    label: "处理备注",
    kind: "textarea",
    maxLength: 512,
    rows: 4,
    span: 24,
  },
];

const leadSearchFields: SiteFieldSpec[] = [
  { key: "name", label: "联系人", kind: "text" },
  { key: "company", label: "公司名称", kind: "text" },
  { key: "phone", label: "联系电话", kind: "text" },
  {
    key: "status",
    label: "处理状态",
    kind: "select",
    options: leadStatusOptions,
    placeholder: "全部状态",
  },
];

export const siteConfigResource: SiteResourceSpec = {
  key: "site-config",
  label: "站点配置",
  path: "/site/config",
  itemLabel: "站点配置",
  fields: [
    { key: "siteName", label: "站点名称", kind: "text", maxLength: 128 },
    { key: "phone", label: "联系电话", kind: "text", maxLength: 64 },
    { key: "email", label: "联系邮箱", kind: "text", maxLength: 128 },
    {
      key: "address",
      label: "联系地址",
      kind: "text",
      maxLength: 255,
      span: 24,
    },
    { key: "icpNo", label: "ICP备案号", kind: "text", maxLength: 128 },
    {
      key: "publicSecurityNo",
      label: "公安备案号",
      kind: "text",
      maxLength: 128,
    },
    {
      key: "copyrightText",
      label: "版权信息",
      kind: "text",
      maxLength: 255,
      span: 24,
    },
    fileIdField("wechatQrFileId", "微信二维码"),
  ],
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "siteName", label: "站点名称", minWidth: 180 },
    { key: "phone", label: "联系电话", minWidth: 130 },
    { key: "email", label: "联系邮箱", minWidth: 180 },
    { key: "icpNo", label: "ICP备案号", minWidth: 160 },
    { key: "updateTime", label: "更新时间", kind: "date", width: 180 },
  ],
  searchFields: [{ key: "siteName", label: "站点名称", kind: "text" }],
  singleton: true,
};

export const bannerResource: SiteResourceSpec = {
  key: "banner",
  label: "轮播图",
  path: "/site/banner",
  itemLabel: "轮播图",
  fields: [
    {
      key: "title",
      label: "标题",
      kind: "text",
      required: true,
      maxLength: 128,
    },
    { key: "subtitle", label: "副标题", kind: "text", maxLength: 255 },
    {
      key: "linkUrl",
      label: "跳转地址",
      kind: "text",
      maxLength: 512,
      span: 24,
    },
    fileIdField("imageFileId", "轮播图片"),
    sortOrderField,
    enabledField,
  ],
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "title", label: "标题", minWidth: 180 },
    { key: "subtitle", label: "副标题", minWidth: 180 },
    { key: "imageFileId", label: "轮播图片", kind: "file-id", width: 100 },
    { key: "sortOrder", label: "顺序", width: 80 },
    {
      key: "enabled",
      label: "状态",
      kind: "boolean",
      width: 90,
      options: enabledOptions,
    },
  ],
  searchFields: [
    { key: "title", label: "标题", kind: "text" },
    enabledSearchField,
  ],
  defaults: { sortOrder: 0, enabled: true },
};

export const partnerResource: SiteResourceSpec = {
  key: "partner",
  label: "合作伙伴",
  path: "/site/partner",
  itemLabel: "合作伙伴",
  fields: [
    {
      key: "name",
      label: "伙伴名称",
      kind: "text",
      required: true,
      maxLength: 128,
    },
    {
      key: "linkUrl",
      label: "伙伴链接",
      kind: "text",
      maxLength: 512,
      span: 24,
    },
    fileIdField("logoFileId", "Logo"),
    sortOrderField,
    enabledField,
  ],
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "name", label: "伙伴名称", minWidth: 180 },
    { key: "linkUrl", label: "伙伴链接", minWidth: 220 },
    { key: "logoFileId", label: "Logo", kind: "file-id", width: 90 },
    { key: "sortOrder", label: "顺序", width: 80 },
    {
      key: "enabled",
      label: "状态",
      kind: "boolean",
      width: 90,
      options: enabledOptions,
    },
  ],
  searchFields: [
    { key: "name", label: "伙伴名称", kind: "text" },
    enabledSearchField,
  ],
  defaults: { sortOrder: 0, enabled: true },
};

export const productResource = contentResource(
  "product",
  "产品",
  "产品",
  "/site/product",
);

export const solutionResource = contentResource(
  "solution",
  "解决方案",
  "解决方案",
  "/site/solution",
);

export const companyNewsResource: SiteResourceSpec = {
  key: "company-news",
  label: "企业新闻",
  path: "/site/news",
  itemLabel: "企业新闻",
  fields: commonNewsFields("新闻标题").map((field) =>
    field.key === "category" ? { ...field, readonly: true } : field,
  ),
  columns: newsColumns,
  searchFields: [
    { key: "title", label: "新闻标题", kind: "text" },
    {
      key: "status",
      label: "发布状态",
      kind: "select",
      options: publishStatusOptions,
      placeholder: "全部状态",
    },
    enabledSearchField,
  ],
  defaults: {
    category: "企业新闻",
    status: "PUBLISHED",
    sortOrder: 0,
    enabled: true,
  },
  fixedQuery: { category: "企业新闻" },
  fixedValues: { category: "企业新闻" },
};

export const industryNewsResource: SiteResourceSpec = {
  key: "industry-news",
  label: "行业动态",
  path: "/site/information",
  itemLabel: "行业动态",
  fields: [
    ...commonNewsFields("动态标题").slice(0, 4),
    { key: "sourceName", label: "来源名称", kind: "text", maxLength: 128 },
    { key: "sourceUrl", label: "原文地址", kind: "text", maxLength: 512 },
    ...commonNewsFields("动态标题").slice(4, 9),
    { key: "featured", label: "首页推荐", kind: "boolean", required: true },
    {
      key: "featuredOrder",
      label: "推荐顺序",
      kind: "number",
      required: true,
      min: 0,
    },
    commonNewsFields("动态标题")[9],
  ],
  columns: [
    ...newsColumns.slice(0, 4),
    { key: "sourceName", label: "来源", minWidth: 120 },
    {
      key: "status",
      label: "发布状态",
      kind: "status",
      width: 100,
      options: publishStatusOptions,
    },
    {
      key: "featured",
      label: "推荐",
      kind: "boolean",
      width: 80,
      options: enabledOptions,
    },
    { key: "publishedAt", label: "发布时间", kind: "date", width: 180 },
  ],
  searchFields: [
    { key: "title", label: "动态标题", kind: "text" },
    { key: "category", label: "行业分类", kind: "text" },
    {
      key: "status",
      label: "发布状态",
      kind: "select",
      options: publishStatusOptions,
      placeholder: "全部状态",
    },
    enabledSearchField,
  ],
  defaults: {
    status: "PUBLISHED",
    sortOrder: 0,
    enabled: true,
    featured: false,
    featuredOrder: 0,
  },
};

export const companyProfileResource: SiteResourceSpec = {
  key: "company-profile",
  label: "公司介绍",
  path: "/site/company-profile",
  itemLabel: "公司介绍",
  fields: [
    { key: "title", label: "介绍标题", kind: "text", maxLength: 128, span: 24 },
    {
      key: "summary",
      label: "介绍摘要",
      kind: "textarea",
      maxLength: 512,
      rows: 3,
      span: 24,
    },
    { key: "foundedYear", label: "成立年份", kind: "text", maxLength: 32 },
    { key: "customerCount", label: "客户数量", kind: "text", maxLength: 32 },
    { key: "teamSize", label: "团队规模", kind: "text", maxLength: 32 },
    fileIdField("coverFileId", "公司封面"),
    {
      key: "contentHtml",
      label: "介绍正文 HTML",
      kind: "textarea",
      rows: 12,
      span: 24,
      placeholder: "请输入经过审核的 HTML 内容",
    },
  ],
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "title", label: "介绍标题", minWidth: 200 },
    { key: "foundedYear", label: "成立年份", width: 110 },
    { key: "customerCount", label: "客户数量", width: 110 },
    { key: "teamSize", label: "团队规模", width: 110 },
    { key: "updateTime", label: "更新时间", kind: "date", width: 180 },
  ],
  searchFields: [{ key: "title", label: "介绍标题", kind: "text" }],
  singleton: true,
};

export const companyHistoryResource: SiteResourceSpec = {
  key: "company-history",
  label: "发展历程",
  path: "/site/company-history",
  itemLabel: "发展历程",
  fields: [
    {
      key: "yearLabel",
      label: "年份或阶段",
      kind: "text",
      required: true,
      maxLength: 32,
    },
    { key: "title", label: "历程标题", kind: "text", maxLength: 128 },
    {
      key: "description",
      label: "历程说明",
      kind: "textarea",
      maxLength: 512,
      rows: 4,
      span: 24,
    },
    sortOrderField,
    enabledField,
  ],
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "yearLabel", label: "年份或阶段", minWidth: 120 },
    { key: "title", label: "历程标题", minWidth: 180 },
    { key: "description", label: "历程说明", minWidth: 240 },
    { key: "sortOrder", label: "顺序", width: 80 },
    {
      key: "enabled",
      label: "状态",
      kind: "boolean",
      width: 90,
      options: enabledOptions,
    },
  ],
  searchFields: [
    { key: "yearLabel", label: "年份或阶段", kind: "text" },
    { key: "title", label: "历程标题", kind: "text" },
    enabledSearchField,
  ],
  defaults: { sortOrder: 0, enabled: true },
};

export const companyCertificateResource: SiteResourceSpec = {
  key: "company-certificate",
  label: "资质证书",
  path: "/site/company-certificate",
  itemLabel: "资质证书",
  fields: [
    {
      key: "name",
      label: "证书名称",
      kind: "text",
      required: true,
      maxLength: 128,
    },
    fileIdField("imageFileId", "证书图片"),
    {
      key: "description",
      label: "证书说明",
      kind: "textarea",
      maxLength: 512,
      rows: 4,
      span: 24,
    },
    sortOrderField,
    enabledField,
  ],
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "name", label: "证书名称", minWidth: 180 },
    { key: "imageFileId", label: "证书图片", kind: "file-id", width: 100 },
    { key: "description", label: "证书说明", minWidth: 240 },
    { key: "sortOrder", label: "顺序", width: 80 },
    {
      key: "enabled",
      label: "状态",
      kind: "boolean",
      width: 90,
      options: enabledOptions,
    },
  ],
  searchFields: [
    { key: "name", label: "证书名称", kind: "text" },
    enabledSearchField,
  ],
  defaults: { sortOrder: 0, enabled: true },
};

export const contactLeadResource: SiteResourceSpec = {
  key: "contact-lead",
  label: "联系咨询",
  path: "/site/contact-lead",
  itemLabel: "咨询线索",
  fields: contactFields(false),
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "name", label: "联系人", minWidth: 110 },
    { key: "company", label: "公司名称", minWidth: 160 },
    { key: "phone", label: "联系电话", minWidth: 130 },
    { key: "source", label: "来源", minWidth: 110 },
    {
      key: "status",
      label: "处理状态",
      kind: "status",
      width: 100,
      options: leadStatusOptions,
    },
    { key: "createTime", label: "提交时间", kind: "date", width: 180 },
  ],
  searchFields: leadSearchFields,
  defaults: { source: "ADMIN", status: "NEW" },
  editActionLabel: "处理",
};

export const demoBookingResource: SiteResourceSpec = {
  key: "demo-booking",
  label: "演示预约",
  path: "/site/demo-booking",
  itemLabel: "演示预约",
  fields: [
    ...contactFields(true).slice(0, 4),
    { key: "preferredDate", label: "期望日期", kind: "date" },
    { key: "preferredWindow", label: "期望时段", kind: "text", maxLength: 32 },
    { key: "topic", label: "演示主题", kind: "text", maxLength: 128, span: 24 },
    ...contactFields(true).slice(4),
  ],
  columns: [
    { key: "id", label: "编号", width: 90 },
    { key: "name", label: "联系人", minWidth: 110 },
    { key: "company", label: "公司名称", minWidth: 160 },
    { key: "phone", label: "联系电话", minWidth: 130 },
    { key: "preferredDate", label: "期望日期", kind: "date", width: 120 },
    { key: "topic", label: "演示主题", minWidth: 160 },
    {
      key: "status",
      label: "处理状态",
      kind: "status",
      width: 100,
      options: leadStatusOptions,
    },
    { key: "createTime", label: "提交时间", kind: "date", width: 180 },
  ],
  searchFields: leadSearchFields,
  defaults: { source: "ADMIN", status: "NEW" },
  editActionLabel: "处理",
};

export const homeResources = [
  siteConfigResource,
  bannerResource,
  partnerResource,
];

export const aboutResources = [
  companyProfileResource,
  companyHistoryResource,
  companyCertificateResource,
];

export const leadResources = [contactLeadResource, demoBookingResource];
