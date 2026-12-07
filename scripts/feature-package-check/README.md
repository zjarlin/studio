# 功能包自包含门禁（feature-package-check）

一个功能 = 一个包 = 装一个依赖就完整组装。

应用里的页面功能必须整包交付：`package.json` + 页面目录（`frontend/views/`，**不要求 `pages.ts`**）+ 对应半边的源码目录。页面、composable、
纯函数与测试落在同一个包的 `frontend/views/<切片>/` 内，接口和模型落在包根 `shared/`，实现落在
`backend/`（历史布局是 `src/views/<切片>/`，门禁仍接受）；跨切片与宿主只认
`views/<切片>/public.ts` 这份导出面。

## 为什么需要它

规范早就写了这条，但技术上只约束了「页面目录叫什么」。于是同一份实现被拆成平行目录各放一半：

```
特效件（历史坏法：改造前；这些目录现在都已各自成包）
  studio/packages/biz/iot/frontend/api/iot/alert/{config,record}/index.ts   ← API
  studio/packages/biz/iot/frontend/api/iot/push-recipient/index.ts          ← API
  studio/packages/biz/iot/frontend/views/iot/alert/**                       ← 页面
  studio/packages/biz/iot/frontend/features/alarm/**                        ← 通道/纯函数
```

装 `@zjarlin/iot-device-ui` 并不等于装上告警。换一个宿主（比如本应用）就得把这些目录
再拼一遍，拼错一处就是白屏或静默不注册。

## 十七条判定

| # | 规则 | 典型坏法 |
| --- | --- | --- |
| 1 | 包清单契约：页面在 `<包>/frontend/views`（历史 `src/views` 也接受）就算页面包；写了 `exports['./pages']` 时它必须指向包内 `pages.ts` | 入口指到包根之外 → 构建期报错；有页面目录却被静默跳过 |
| 2 | 半成品包：有 `frontend/views`（或历史 `src/views`）就必须有 `package.json` 且导出 pages | 文件搬走了、清单没搬，看着像包实际发现不到 |
| 3 | 依赖声明：用到 `@ui-kit/*`、别的功能包别名，必须写进本包清单 | 只装这一个包的宿主装不起来 |
| 4 | 平行目录：`views/<切片>` 用到的同包实现只服务这一个切片 → 搬进切片内 | `frontend/api/iot/alert` 与 `frontend/views/iot/alert` 各一半 |
| 5 | 跨切片/跨包直连：只能引对方的切片公开入口 `views/<B>/public.ts`（含无切片前缀的 `public.ts`），不能伸手进内部文件 | 伸手进对端内部文件，重排目录就崩 |
| 6 | 悬空引用：相对路径 / 别名路径必须解析到真实文件 | 搬家后没改 import |
| 7 | 宿主菜单可达：后端下发的菜单页面，必须由宿主**真的装了**的页面包提供 | 包拆好了，`ui/package.json` 忘了加依赖 → 线上空页 |
| 8 | 宿主依赖可解析：`ui/package.json` 每条 `file:` 指向 studio 的依赖，目录存在且包名一致 | pin 没跟着升，引用了 studio 里不存在的包 |
| 9 | 页面锚点字段可解释：`v-meta` 的每个键都必须在 `meta-fields.ts` 注册过；由 ≥2 个包供页面的目录若分布在**不同顶层文件夹**（推不出唯一 URL），必须有一个页面写 `parent` | 拼成 `mobilScreen` 不报错、静默不生效；共享目录跨了文件夹却没人钉 URL → 拆包时滑回拼音、旧目录停用 |
| 10 | 组态能力包的包级边界：清单契约、跨包相对路径、伸手进别人 `frontend/*`（或历史 `src/*`）、包级成环、模板/样式引用可解析（`boundaries.mjs`） | 组态的能力包（kernel / host / widgets / fbd / cad / editor / agent / flow）一个页面都没有，前 9 条一条都轮不到它们 |
| 11 | 宿主验收脚本的别名加载器：裸 `node` 起的脚本，闭包里命中 studio 源码别名就必须带 `--import register-dependencies.mjs`（`host-scripts.mjs`） | 拆包后 studio 内部按 `@canvas-kernel/*` 互引，裸 `node` 一进模块就 `ERR_MODULE_NOT_FOUND`，`set -eu` 中断整条流水线 |
| 12 | 源码里没有旁路页面配置：`pages.config.json` / `pages.config.schema.json` 既不能存在于磁盘，也不能在源码里被引用（`checkNoSidecarPageConfig`） | 把页面字段搬回 JSON 就等于把「改 .vue 没反应」这个坑埋回去；删了文件却留着读取路径更糟——静默走默认值 |
| 13 | 树操作只有一个实现：扫描范围内的源码不允许手写「父 → 子」分组表、递归建树、挂子节点，必须用 `@zjarlin/tree-kit`（`checkTreeKitUsage`） | 转树在这仓里被手写过六遍，每份都带自己的坑；再写一份就是第七遍 |
| 14 | 菜单显隐只有一个判据：菜单语义的源码里不允许出现 `mobileHidden` / `hideOnMobile` / `desktopOnly` / `mobileVisible`，也不允许按屏宽 `filter` 菜单（`checkSingleMenuVisibility`） | 给菜单行加第二套显隐 → PC 与移动端从同一份数据算出两种菜单，管理员改 `visible` 没效果 |
| 15 | 测试文件必须住在自己的 `tests/`（或 `test/` / `__tests__/`），不许与源码同目录（`checkTestPlacement`） | 与源码同目录的测试跟着每一次搬文件改 import；还会被 tsconfig 的通配捞进 program |
| 16 | 生成物一律不进源码目录，必须落在所属包的 `generated/`（`checkGeneratorsOutsideSource`） | `src/` 里混着生成物 → 「哪些文件能改」只能靠记，下一次生成把手改抹掉 |
| 17 | 后端半边必须进生成物：包导出 `./controllers` / `./entities` / `./operations` 之一、且在宿主依赖里（`ui` ∪ `backend-ts`），就必须出现在对应的 `generated/*.generated.ts` 里；反过来生成物里的包不能已从依赖删掉（`checkBackendHalves`） | 判据被改窄或改了依赖没重跑生成器时，bun workspaces 的 hoist 会让 `import` 照样解析成功 → 端点静默 404（`system-logger` 丢过四个） |

### 第 8 条：装得上才算「装一个依赖」

`"@zjarlin/xxx": "file:../studio/packages/<桶>/<目录>"` 指向的目录不存在时，干净检出上的
`bun install --frozen-lockfile` 直接失败；本地反而因为 `node_modules` 里留着上一轮的软链而看不出来。
某宿主的 `main` 一度就是这样：`7ca17d7` 加了 `@zjarlin/axios-configuration`，
studio 的 pin 却停在该包合入之前（包只在另一条分支上）。引出这一条的教训是：
**门禁必须能独立发现「宿主的依赖世界是坏的」**，而不是等人去构建才发现。

「共享」只认**包外的真实调用方**：包内单切片独占不叫共享，只是没搬完。

### 第 7 条为什么不能按「菜单前缀」判

前缀太粗：`iot-device/` 会被 `@zjarlin/iot-device-ui` 覆盖，所以 `iot-alert`、`iot-rule`（当时还是独立包）整个包都没装，
「前缀下有没有页面」照样通过——这条判定对那次事故完全失效。

改成按 component 判：先算出「最终仍下发」的 component，再看它由谁提供。
component 的现行状态从仓库里两种真实写法合成：

- **显式启停**（iot-platform 写法）：按版本顺序重放迁移，只认 `SET ... "status" = 0/1`、
  `"visible" = FALSE/TRUE` 这类真动状态的语句；`SET "component" = 'x'` 的 `x` 是新锚点，
  同语句 `WHERE` 里的旧路径被改写走记停用。只改排序/名称/图标的不动状态。
- **白名单放行**（宿主历史写法）：`NOT (... "component" LIKE 'x/%' ...)` 内的前缀继续下发。
  只认这个上下文——停用清单也写 `LIKE 'x/%'`，一并收进来会把「刻意停用」误判成「承诺下发」。

两条都不展开 `LIKE` 通配、不重建数据库终态，也不会替「没有提供方」的 component
（如靠本地代码生成页解析的 `generated/Xxx/index`）猜归属：宁可漏掉一个已经死掉的历史路径，
也不误报活页面。

### 第 9 条：字段必须有解释，URL 必须有人钉

页面锚点 `v-meta` 里的每一个键，都必须在 `permission-meta` 的 `meta-fields.ts` 里登记过
（`BUILTIN_META_FIELDS` 或 `registerMetaField()`）。这条门禁的字段清单**从那个文件里抽**，
不在这里再抄一份——抄一份的下场是两处慢慢分叉，然后采集器认的字段和门禁认的字段不是同一批。

为什么逐键校验：采集器对未登记字段的处理是「原样透传、不报错」（扩展要能加自己的字段），
所以 `mobilScreen: true` 这种拼写错误一路安静通过，只表现为「这一页没有变成移动壳」。
唯一能在合并前发现它的地方就是这道门禁。

`v-meta` 的字段分三类归属，全部写在模板里：

| 写什么 | 谁读 | 说明 |
| --- | --- | --- |
| `name` / `parentName`（旧名 `group`） | 采集器 | 这页叫什么、挂在哪个中文目录下 |
| `path` / `hidden` / `disabled` / `button` / `permission` / `keepAlive` | 采集器 | 页面自己的功能字段，跟着页面走（`path` 与 `parent` 是逃生口，正常不用写） |
| `layout`（旧写法 `mobileScreen`） | 采集器 → 路由 `meta` → 宿主 `App.vue` 的 `shellOf` | 这一页渲染在哪个壳里：`admin` / `mobile` / `fullscreen`（不挂壳） |
| `icon` / `order` | 后端菜单配置 | 采集只在首次生效；管理员界面能改，所以写了会劝删 |

字段「谁读、什么类型」只有 `meta-fields.ts` 一处定义；字段清单看
[permission-meta 的字段注册表](../../packages/common/infra-ui/permission-meta/README.md#字段注册表)。

目录 URL 现在是**约定**，不是需要跨文件协调的东西：页面所在的文件夹名就是目录段
（`system/` → `/system`，`iot/` → `/iot`，`mobile/` → `/mobile`），页面段取自己的文件位置。
所以一页只要 `{ name, parentName }`：

```vue
<!-- 文件在 frontend/views/system/user/index.vue → /system/user -->
<div v-meta="{ parentName: '系统管理', name: '用户管理' }" />
```

只有一个例外推不出来：同一个中文目录的页面**分散在不同顶层文件夹**里。那时才需要有人在一页上写
`parent: '/前缀'` 钉住。写了两处不同值采集器报冲突，不按「后写的赢」处理。

本仓现状（全部可推）：`系统管理 /system`（10 个包 26 页 153 钮，全在 `system/`）、
`基础设施 /infra`（`infra/`）、`物联网 /iot`（`iot/`）、`组态 /scada`（`scada/`）、
`移动端 /mobile`（`mobile/`）。

所以门禁分两半，都要为 0：

**A. 字段可解释。** 页面锚点（文件里第一个 `v-meta` 对象，以及任何带 `parentName` / `group`
的对象）里的每个键都必须登记过；未登记就报错、列出可用字段、指路 `registerMetaField()`。
把字段值当键写（`boolean: true`）单独给一句「是不是漏了引号」。旧名 `group` 报错并指路
`parentName`。按钮上的 `v-meta`（没有 `parentName` 且不是文件首个对象）只查前两条——
按钮写 `permission` 是既有合法写法。

**B. 推不出 URL 的共享目录必须有人钉。** 由 ≥2 个包供页面的中文目录，若那些页面分布在**不同顶层
文件夹**里（`system/` 与 `admin/` 混着），必须有一个页面写 `parent: '/前缀'`；同文件夹一律放行，
因为文件夹名已经唯一决定了 URL。单包独占的目录不强制——包不在，页面也不在，URL 不会漂。

验收口径：`node studio/scripts/feature-package-check/cli.mjs .` 为 0 项；再**逐个把某个包从
宿主依赖里去掉重算**，目录 URL 不变——同文件夹的目录由结构保证，跨文件夹的由 `parent` 保证。

### 第 12 条：页面配置不允许再走旁路

页面的事实只能写在它自己的 `.vue` 的 `v-meta` 里。这条门禁阻挡的是一个**已经被判定为方向错误、
并整层删除**的设计复活：

| 曾经的落点 | 放什么 | 为什么删 |
| --- | --- | --- |
| 宿主 `ui/pages.config.json` | 目录表（中文名 → URL 前缀） | 改一个目录 URL 要看两个文件；第三条依赖它的包不知道这套 schema |
| 各页面包根 `pages.config.json` | 页面覆盖（`path` / `hidden` / `disabled` / `button` / `permission` / `keepAlive` / `alwaysShow`） | 同一个页面要读两个文件才知道它是什么，改 `.vue` 常常「没反应」 |
| `permission-meta/pages.config.schema.json` | 上面两份的 JSON Schema | 字段白名单在采集器里还有第二份；加一个 `mobileScreen` 要改三处 |
| `permission-meta/src/catalog/page-settings.ts` | 读写、白名单、错误文案 | 旁路层的中枢，没了它其余三份自然失效 |

判据两条，都要为 0：

- **A. 磁盘上没有这类文件。** 扫 `ui/` 与 `studio/packages/`，文件名以 `pages.config` 开头的
  源码文件一律报错，文案指路「字段写 `v-meta`、目录 URL 写 `parent`」。
- **B. 源码里不引用它。** 扫 `ui/` 与 `studio/packages/` 下的
  `.vue` / `.ts` / `.tsx` / `.mts` / `.cts` / `.mjs` / `.cjs` / `.js` / `.json`，
  出现 `pages.config` 就报错。只删文件不删读取路径更危险——代码会走「读不到就取默认值」，
  表现为「这个字段怎么设都没用」。

`.md` / `.feature` 不受限：解释「为什么不要这么做」时必须能写出这个名字，否则文档没法讲清历史。
构建产物（`dist`）与 `node_modules` 也跳过——那些是别人写的内容。

回归在 `index.test.mjs` 的「源码里禁止出现旁路页面配置」五条：干净仓库不误报、文件复活被抓、
源码引用被抓、文档豁免、产物豁免。

### 第 13 条：树操作只有一个实现

平铺列表转树在这个仓里被手写过 **六遍**：菜单树、部门树、地区树、产品/设备分类树、
壳导航树、鉴权树。每一份都带着自己的坑，而且坑还不一样：

| 坑 | 谁踩过 |
| --- | --- |
| 直接给入参挂 `children`，同一份数据调两次就把上一轮的子节点带进下一轮 | 旧 `ui-kit/utils/tree.ts` |
| 叶子挂 `children: []`，被表格/树组件判成「有子节点」并画出展开箭头 | 旧 `buildAreaTree` / `buildMenuTree` |
| 成环时死循环（`Set.add` 返回值恒真，写进 `while` 条件等于没防护） | `validateMenuParentChange` 真红过一次 |
| 成环时静默丢节点 | 旧分类树 |
| 剪枝时把未命中的子节点一起带出去（`{ ...node }` 展开的副产物） | 旧 `buildCategoryTree` |

现在这些语义只在 `@zjarlin/tree-kit` 里实现一次，并由它自己的 38 条用例固定：
`listToTree` / `treeToList` / `eachTree`（带 `parent` / `depth` 上下文）/ `findNode` /
`findNodeAll` / `findPath` / `findPathAll` / `findParentId` / `filterTree` / `treeMap` /
`withoutSubtree` / `removeNode` / `dropUnreachable` / `defaultTreeProps`。

判据是三条正则，只认树语义的标识符：

- `childrenByParent* = new Map` —— 手写「父 → 子」分组表；
- `const buildNode = (` —— 手写递归建树；
- `.children.push(` —— 手写挂子节点（**不带** `.` 前缀的 `children.push(...)` 不算：
  那是在拼请求体数组，`menu-write.ts` 就是这种）。

扫描范围刻意只有「已知会做树操作」的目录（导航、布局、菜单/部门/地区/鉴权/租户、IoT 分类），
不覆盖全仓：`permission-meta` 的模板树是 Vue AST，`scada-editor` 的是绘图图元，
两者都不该套这份契约。文件里已经 `from '@zjarlin/tree-kit'` 的也跳过——
它可能确实要自己控制遍历顺序。

### 第 17 条：接了前端就等于接上后端

「装一个依赖就完备组装」的最后一段是后端：页面能被发现（第 7 条），端点也要能被挂上。

三个生成器（`bundle-controllers` / `bundle-entities` / `bundle-operations`）的判据是
**「宿主装了的包」= `ui/package.json` ∪ `backend-ts/package.json` 的直接依赖**
（`backend-ts/scripts/feature-dependencies.ts`）。前端半边与后端半边是同一个包，
所以接新包只写 `ui/package.json` 一处；纯后端包（没有 `frontend/views`）才只写 `backend-ts`。

这条推导坏起来**是静的**：bun workspaces 会把 `studio/packages/**` 全部 hoist 到根
`node_modules`，即使生成器漏掉了某个包，`import '@zjarlin/x/controllers'` 也解析得成功。
症状于是不是报错，而是：

- 前端页面装了、菜单也下发了；
- 后端三个生成物里没有这个包；
- 点进去的接口 404，构建、类型检查、单元测试全绿。

`system-logger` 就是这样丢过四个端点。所以门禁盯住两件事，都必须为 0：

1. 装了且导出后端半边的包，必须出现在对应的 `generated/*.generated.ts` 里
   —— 抓「生成器判据被改窄」与「改了依赖没跑 `bun run bundle:all`」；
2. 生成物里的包必须仍在宿主依赖里 —— 抓「删了依赖但没重新生成」。

生成物不存在时这条不判定：过期由 `tests/contracts/*-manifest.test.ts` 的逐字比对守。

## 用法

```bash
# 在应用仓库根（含 studio/ 与 ui/）
node studio/scripts/feature-package-check/cli.mjs
bash studio/scripts/verify-submodule-pin.sh
```

两个都是只读脚本，非 0 即中断构建。CI 里已经是独立步骤（见 `.teamcity-*/settings.kts` 的
「前端静态门禁」），本仓库自身也用 `bun run test:feature-package` 覆盖夹具回归。

## 子模块 pin 为什么也要查

2026-11-11 的事故：父仓 `main` 的 `studio` gitlink 指向的提交没推送到共享远端。干净 agent 上
`git submodule update --init` 直接失败；本地则因为工作树里留着上一轮的文件，看起来「一切正常」。
推送顺序有硬要求：**先推 studio，再推父仓的 gitlink**。


## 新增功能包

1. 建 `studio/packages/biz/<功能>/`：`package.json`（`exports: { './frontend/*': './frontend/*' }`）+
   `frontend/views/<切片>/`（包根**不要**再套一层 `src/`：前端就是 `frontend/`，后端就是 `backend/`，
   没有的半边不建）。**不写 `pages.ts`**，页面目录本身就是发现契约；
2. 切片内自带 `shared/` 契约、`backend/` 实现、`frontend/views/` 页面与测试；对外只经
   `public.ts` 导出页面能力，前端通过 DI 使用 shared 服务；
3. 宿主 `ui/package.json` 加一条依赖即可（仓库根 `bun install`）。包带后端半边时再往
   **不需要**再往 `backend-ts/package.json` 写一次：生成器取 `ui ∪ backend-ts` 的并集。
   只有纯后端包才写 `backend-ts/package.json`。`workspaces` 是通配模式，
   不用往里加条目；短别名（`@iot-device/`）只服务**已有**包的简写，不是接新包的前提；
   包内用相对路径、跨包用包名。
4. 跑一次本门禁：0 项才算「装一个依赖就完备组装」。

## 具名入口与「源码目录同名」的区别

第 10 条拦的是「绕过 exports 按文件路径穿过去」。但「路径里出现 `frontend/` 或 `src/`」本身
不是判据：清单里**显式写出的非通配子路径**就是对方主动公开的具名入口。

最典型的是 `@zjarlin/cordis-ext/frontend/vue`——`cordis-ext` 的物理目录叫 `frontend/`，而它的
`exports` 里写着 `"./frontend/vue": "./frontend/vue.ts"`。按目录名判会把它当成违规，实际它比
任何别名都更稳定：改内部文件名，`exports` 是唯一需要同步的地方。

判据只看清单（`isNamedExport`）：

| 清单写法 | 判定 | 理由 |
| --- | --- | --- |
| `"./frontend/vue": "./frontend/vue.ts"` | 合规 | 具名入口：对方承诺了这个公开名字 |
| `"./frontend/*": "./frontend/*"` | 违规 | 通配等于「整个目录都是 API」，即「目录即边界」 |
| 完全没有对应键 | 违规 | 真的按文件路径穿过去了 |

带扩展名的写法（`…/frontend/vue.ts`）会按无扩展名再查一次，让 `allowImportingTsExtensions`
下的显式后缀走同一条判定；夹具在 `boundaries.test.mjs`（合规 + 通配两个负例）。

## 宿主别名依赖声明

`checkHostDependencies` 同时扫描 `ui/src` 与 `ui/vite.config.ts`。
`@studio/common/devtools` / `@studio/common/element-picker` 与对应包名子路径必须声明依赖；
源码别名能解析不能替代 `package.json` 声明。新增映射时同时覆盖未声明、已声明、相似前缀不误报。
回归命令（182 TeamCity 执行）：`node --test studio/scripts/feature-package-check/tests/index.test.mjs`。

## 第十一条为什么必须静态查

`--import` 漏掉的报错长得像「环境没装依赖」（`Cannot find package '@canvas-kernel/template'`），
但 `bun install --frozen-lockfile` 是好的，缺的只是脚本入口那一段。等 CI 跑到一半再发现，dev 与 prod 两条流水线
都已经断了；静态扫一遍 `ui/package.json` 只要几百毫秒。

判据与 Node 的实际加载顺序一致：从脚本入口**只沿相对 import** 走传递闭包（裸包名由各包自己的
`node_modules` 提供，与别名无关），闭包里出现 `studio/` 前缀的别名就要求加载器。三处边界必须有：

- `--import <值>` 的值本身也是 `.mjs`，当成入口会让「已带加载器」的脚本反判成缺加载器；
- 注释里的 `import ... from '<某个浅别名>'` 是别名表的说明示例，不是真实引用（夹具用的是别名表里仍然存在的条目，否则这条断言会退化成恒真）；
- 字符串里的 `https://` 不能当行注释起点，否则其后的真实 import 被吞掉。

三处都真实误报过，夹具在 `host-scripts.test.mjs`（9 条）。另外：相对 import 解析不到真实文件时
记入 `unresolved` 取证清单，**既不算命中，也不静默当成「没有依赖」**——写这条门禁时自己的夹具
把三层目录写成两级 `../../`，闭包断在半路，断言照样全绿。

> 手写 Vite config 的脚本还有第二处要补：`resolve.alias` 要铺 `...studioAliases()`。
> 那是运行期解析，静态闭包看不见，由 `ui/scripts/verify-scada-feature-packages.mjs` 在 182 上按产物断言。
