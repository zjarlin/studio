官网的ui
# 站点内容管理页面包

## 页面注册

`pages.ts` 导出 Vue 页面加载器，宿主会自动发现本目录。后端菜单 `component` 与文件路径一一对应：

| 菜单 component             | 管理内容                     |
| -------------------------- | ---------------------------- |
| `site/home/index`          | 站点配置、轮播图、合作伙伴   |
| `site/product/index`       | 产品                         |
| `site/solution/index`      | 解决方案                     |
| `site/news/company/index`  | 企业新闻                     |
| `site/news/industry/index` | 行业动态                     |
| `site/about/index`         | 公司介绍、发展历程、资质证书 |
| `site/leads/index`         | 联系咨询、演示预约           |

## 宿主契约

- `@/config/axios` 提供携带宿主登录令牌的请求实例。
- `ContentWrap`、`Pagination` 和 `Icon` 由宿主全局注册。
- Element Plus 由宿主统一安装和配置。
- API 返回分页结构 `{ list, total }`，实体主键为字符串或数字。

图片相关字段通过宿主请求实例调用 `/infra/file/upload-with-id`，并按字符串保存返回的文件 ID，以保留 19 位主键精度。预览统一使用 `/infra/file/content/{id}`。
