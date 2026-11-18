# 驱动功能包（@zjarlin/iot-driver-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-driver-ui": "file:../studio/packages/biz/iot-driver"`，
「物联网 → 驱动插件」列表、插件详情（上传/重载/自检/测试 curl）与驱动连接配置就同时到位，
不需要再引用包内任何深层文件。

## 页面

两个页面锚点带 `v-meta`，由后端菜单 `component`（`iot/plugin/index`、`iot/plugin/detail/index`）装载：

| 页面 | 组件路径（相对包根） | 路径 | 路由记录名（`defineOptions({ name })`） |
| --- | --- | --- | --- |
| 驱动插件 | `frontend/views/iot/plugin/index.vue` | `/iot/plugin` | `IoTPlugin` |
| 插件详情 | `frontend/views/iot/plugin/detail/index.vue` | `/iot/plugin/detail/:id`（`hidden: true`） | `IoTPluginDetail` |

- 两条 `v-meta` 都只写 `parentName: '物联网'` + `name`，没有 `path` / `hidden` / `button`：
  目录 URL 由宿主 `ui/pages.config.json` 的 `directories`（`物联网 → /iot`）钉住，
  路径与 `hidden` 这类功能性字段写在**包根** `pages.config.json`：

  ```json
  { "pages": { "iot/plugin/detail/index": { "path": "/iot/plugin/detail/:id", "hidden": true } } }
  ```

  机制见 `studio/packages/common/permission-meta/frontend/catalog/page-settings.ts`
  （优先级：`v-meta` 显式值 > 包配置 > 推导）。**不要把这些字段写回 `.vue`**，也不要改包内
  `pages.config.json` 的键名（键是相对 `frontend/views` 的组件路径，不带 `.vue`）。
- `iot/plugin/index` 没写 `path`，由文件位置推导：去掉结尾 `index` → `/iot/plugin`。
- 插件详情必须 `hidden: true`：它不是列表页的第二份入口，只能从行内「查看」跳入。

包内还有**一个没写 `v-meta` 的页面**：`frontend/views/IotDriverBinding/index.vue`（连接配置，
`defineOptions({ name: 'IotDriverBinding' })`）+ `IotDriverBindingDetail.vue` + `IotDriverBindingApi.ts`。
它是 Studio 生成后固化为源码的单表**只读**页（Studio 的实体页模板，但这里只落成了
列表 + 详情弹窗：页面只有「查询 / 重置 / 查看」，`IotDriverBindingApi.ts` 也只导出
`page` / `get` / `simple-list` / `list-by-condition` 四个读接口，没有 create/update/delete），
菜单目录里没有这个 component，当前也没有菜单入口，只能按 component 直连。
**不要顺手给它补 `v-meta`**：page-catalog 会把 `v-meta` 采进菜单声明，
等于凭空多出一项侧栏菜单；要变成可写页得先补 API 与按钮，不是补锚点。

## 目录结构

```
pages.ts                              页面入口（import.meta.glob('./frontend/views/**/*.{vue,tsx}')）
pages.config.json                     页面覆盖：插件详情的 path / hidden
frontend/views/iot/plugin/
  index.vue                           插件列表（卡片/列表两种视图、重新加载、批量上传、测试 curl）
  detail/index.vue                    插件详情（配置项、健康状态、上传 jar、测试）
  api.ts                              `/iot/plugin-config/*`（PluginConfigApi）
  driver-api.ts                       `/iot/driver/*`（驱动能力、REST 端点、测试、匹配）
  driver-health.ts                    健康状态纯函数：状态 → 中文标签 / el-tag 类型 / 注册文案
  driverTestCurl.ts                   `renderDriverTestCurl()`：把测试参数渲染成可复制的 curl
  DriverTestCurlDialog.vue            测试 curl 弹窗（列表与详情共用）
  PluginConfigForm.vue                新建/编辑插件配置表单
  PluginImportForm.vue                单包上传（详情页用）
  PluginBatchImportForm.vue           批量上传（列表页用）
frontend/views/IotDriverBinding/           生成后固化的连接配置页（无 v-meta、无菜单入口）
```

- 本包**没有 `public.ts`**：不对外提供 SPI，宿主只按菜单 `component` 解析页面。
- `driver-health.ts` 是纯函数（无副作用、无 import）：`UP/DEGRADED/DOWN/UNKNOWN`
  → 正常/警告/异常/未测试，`success/warning/danger/info`；`registered` → 已注册/未注册/未知。
  列表与详情共用同一份，不要各写一个映射表。
- `driverTestCurl.ts` 同理：把「驱动 + 端点 + 参数」渲染成 `curl` 文本，弹窗只负责展示与复制。

## 边界与门禁

- 本包不导出组件，其他功能包不得 `import '@iot-driver/...'` 的深层文件（门禁第 5 条判跨包直连）。
  某天别的包要用健康标签，先在包内加 `public.ts`，而不是让对方伸手进来。
- 依赖只声明 `peerDependencies`（`vue`、`vue-router`、`element-plus`、`@zjarlin/ui-kit`），
  不自带 `node_modules`。注意**没有** `@zjarlin/system-api`：本包不走 `system-api` 的
  实体 CRUD 客户端，全部接口都直接 `@ui-kit/http`（`IotDriverBinding` 那 4 个读接口也是手写的）。
- 宿主别名 `@iot-driver` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、
  `studio/tsconfig.json` 三份都写了），必须排在 `@iot` 之前。
- 门禁在仓库根跑：`node studio/scripts/feature-package-check/cli.mjs`，九条口径见
  `studio/scripts/feature-package-check/README.md`。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在。
- 第 9 条现在判两件事，本包都满足（最近一次实测 `EXIT=0`）：A「页面锚点只写名字」——
  两个 `v-meta` 都只有 `parentName` + `name`，`path` / `hidden` 在包根 `pages.config.json`；
  B「共享目录须在宿主目录表登记」——`物联网` 已由宿主 `ui/pages.config.json` 的 `directories`
  登记为 `/iot`。**不要再往 `.vue` 里补 `parent`**：目录 URL 只由宿主目录表保证。

## 接口

| 前端文件 | 接口 |
| --- | --- |
| `plugin/api.ts` | `/iot/plugin-config/{page,get?id,create,update,delete?id,update-status,reload,enable-uploaded,upload-files,artifact-list}` |
| `plugin/driver-api.ts` | `/iot/driver/{list,capability-list,capability-group-list,rest-endpoint-list,test,match}` |
| `IotDriverBinding/IotDriverBindingApi.ts` | `/iot/driver-binding/{page,get?id,simple-list,list-by-condition}` |

- 上传是 `POST /iot/plugin-config/upload-files`（multipart，`file` 字段），上传后还要
  `POST /iot/plugin-config/enable-uploaded` 才会被加载；`artifact-list` 列出已落盘的 jar。
- `POST /iot/plugin-config/reload` 重新加载全部插件；`PUT /iot/plugin-config/update-status`
  开关单个插件。两者都会改运行期状态，验收时别在共享环境上反复点。
- 自检（试读 / `health`）走 `/iot/driver/test` 与插件配置上的 `health` 字段，
  不写库；`/iot/driver/match` 只做协议匹配建议。

## 验证

```bash
# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

- 本包没有 `*.test.mjs`：三个纯函数（`driver-health`、`driverTestCurl`、健康标签映射）都没有测试文件，
  想单测先补 `*.test.mjs` 再写进这里，不要凭空引用不存在的脚本。
- 界面验收在 182 流水线部署后做（本机只编辑与只读静态检查，不构建、不安装）：
  插件列表能在卡片/列表视图切换、能批量上传并「重新加载」、健康标签随 `/iot/driver/test` 结果变化、
  详情页能上传单个 jar 并看到 `artifact-list`、测试 curl 弹窗里复制出的命令能直接跑。
