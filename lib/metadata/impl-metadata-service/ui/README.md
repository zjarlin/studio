# Studio 元数据管理页面

提供 Library、模型、DTO、字典、常量、函数、约定文件、契约和应用的 Vue 管理页面。页面由宿主后台壳消费，不提供登录、路由器或侧栏。

## 页面注册

`pages.ts` 导出页面加载器，宿主自动发现本目录。后端菜单 `component` 与 `src/views` 下的相对路径一一对应：

| 菜单 component | 管理内容 |
| --- | --- |
| `infra/metadata/index` | 模型与字段元数据 |

## 宿主契约

- 页面使用应用挂载路径下的 Studio 元数据协议：`${VITE_BASE_URL}/studio/api/lowcode/**`，成功码是 `0`。
- 该协议与宿主后台的 `/admin-api` 前缀不同，因此页面包内自带 `src/api/studioMetadata.ts`，通过宿主 `@/utils/auth` 读取访问令牌。
- `ContentWrap`、`Pagination`、`Dialog` 和 `Icon` 由宿主全局注册。
- Element Plus 由宿主统一安装和配置。

维护约定见模块 `README.md` 与仓库 `AGENTS.md`。
