# 功能包自包含门禁（feature-package-check）

一个功能 = 一个包 = 装一个依赖就完整组装。

应用里的页面功能必须整包交付：`package.json` + `pages.ts` + 对应半边的源码目录。页面、composable、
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

装 `@zjarlin/iot-device-ui` 并不等于装上告警。换一个宿主（比如 water-treatment）就得把这些目录
再拼一遍，拼错一处就是白屏或静默不注册。

## 十二条判定

| # | 规则 | 典型坏法 |
| --- | --- | --- |
| 1 | 包清单契约：`exports['./pages']` → 包根 `pages.ts`，页面在 `<包>/frontend/views`（历史 `src/views` 也接受） | 入口指到包根之外的 `pages.ts`，`discoverPagePackages` 静默跳过 |
| 2 | 半成品包：有 `frontend/views`（或历史 `src/views`）就必须有 `package.json` 且导出 pages | 文件搬走了、清单没搬，看着像包实际发现不到 |
| 3 | 依赖声明：用到 `@ui-kit/*`、别的功能包别名，必须写进本包清单 | 只装这一个包的宿主装不起来 |
| 4 | 平行目录：`views/<切片>` 用到的同包实现只服务这一个切片 → 搬进切片内 | `frontend/api/iot/alert` 与 `frontend/views/iot/alert` 各一半 |
| 5 | 跨切片/跨包直连：只能引对方的切片公开入口 `views/<B>/public.ts`（含无切片前缀的 `public.ts`），不能伸手进内部文件 | 伸手进对端内部文件，重排目录就崩 |
| 6 | 悬空引用：相对路径 / 别名路径必须解析到真实文件 | 搬家后没改 import |
| 7 | 宿主菜单可达：后端下发的菜单页面，必须由宿主**真的装了**的页面包提供 | 包拆好了，`ui/package.json` 忘了加依赖 → 线上空页 |
| 8 | 宿主依赖可解析：`ui/package.json` 每条 `file:` 指向 studio 的依赖，目录存在且包名一致 | pin 没跟着升，引用了 studio 里不存在的包 |
| 9 | 页面锚点只写名字：`v-meta` 只许 `parentName` + `name`；由 ≥2 个包供页面的目录必须在宿主 `ui/pages.config.json` 的 `directories` 登记 | 页面自带 `parent` / `path` → 拆包时目录滑回拼音、旧目录停用、目录授权丢失；共享目录未登记同理 |
| 10 | 组态能力包的包级边界：清单契约、跨包相对路径、伸手进别人 `frontend/*`（或历史 `src/*`）、包级成环、模板/样式引用可解析（`boundaries.mjs`） | 组态的能力包（kernel / host / widgets / fbd / cad / editor / agent / flow）一个页面都没有，前 9 条一条都轮不到它们 |
| 11 | 宿主验收脚本的别名加载器：裸 `node` 起的脚本，闭包里命中 studio 源码别名就必须带 `--import register-dependencies.mjs`（`host-scripts.mjs`） | 拆包后 studio 内部按 `@canvas-kernel/*` 互引，裸 `node` 一进模块就 `ERR_MODULE_NOT_FOUND`，`set -eu` 中断整条流水线 |

### 第 8 条：装得上才算「装一个依赖」

`"@zjarlin/xxx": "file:../studio/packages/<桶>/<目录>"` 指向的目录不存在时，干净检出上的
`npm ci` 直接失败；本地反而因为 `node_modules` 里留着上一轮的软链而看不出来。
water-treatment 的 `main` 一度就是这样：`7ca17d7` 加了 `@zjarlin/axios-configuration`，
studio 的 pin 却停在该包合入之前（包只在另一条分支上）。引出这一条的教训是：
**门禁必须能独立发现「宿主的依赖世界是坏的」**，而不是等人去构建才发现。

「共享」只认**包外的真实调用方**：包内单切片独占不叫共享，只是没搬完。

### 第 7 条为什么不能按「菜单前缀」判

前缀太粗：`iot-device/` 会被 `@zjarlin/iot-device-ui` 覆盖，所以 `iot-alert`、`iot-rule` 整个包都没装，
「前缀下有没有页面」照样通过——这条判定对 water-treatment 那次事故完全失效。

改成按 component 判：先算出「最终仍下发」的 component，再看它由谁提供。
component 的现行状态从仓库里两种真实写法合成：

- **显式启停**（iot-platform 写法）：按版本顺序重放迁移，只认 `SET ... "status" = 0/1`、
  `"visible" = FALSE/TRUE` 这类真动状态的语句；`SET "component" = 'x'` 的 `x` 是新锚点，
  同语句 `WHERE` 里的旧路径被改写走记停用。只改排序/名称/图标的不动状态。
- **白名单放行**（water-treatment 写法）：`NOT (... "component" LIKE 'x/%' ...)` 内的前缀继续下发。
  只认这个上下文——停用清单也写 `LIKE 'x/%'`，一并收进来会把「刻意停用」误判成「承诺下发」。

两条都不展开 `LIKE` 通配、不重建数据库终态，也不会替「没有提供方」的 component
（如靠本地代码生成页解析的 `generated/Xxx/index`）猜归属：宁可漏掉一个已经死掉的历史路径，
也不误报活页面。

### 第 9 条：拆包不该改变任何一个 URL

页面锚点 `v-meta` 只回答两件事：这页叫什么、挂在哪个中文目录下。

```vue
<div v-meta="{ parentName: '系统管理', name: '用户管理' }" />
```

目录的 URL 与页面的功能性字段（`path` / `hidden` / `disabled` / `button` / `permission` /
`keepAlive` / `alwaysShow` / `icon` / `order`）**不写在模板里**，分两处：

| 写什么 | 写在哪 | 谁读 |
| --- | --- | --- |
| 中文目录名 → URL 前缀（`系统管理: '/system'`） | **宿主** `ui/pages.config.json` 的 `directories` | 应用路由命名空间，不归任何页面包 |
| 页面覆盖字段（`path` / `hidden` / `disabled` / `button` / `permission` / `keepAlive` / `alwaysShow`） | **包根** `pages.config.json` 的 `pages`（键是相对页面目录的组件路径，不带 `.vue`） | 跟着提供页面的包一起走 |
| 这页叫什么、挂在哪个目录下 | 页面 `v-meta` 的 `name` + `parentName` | 页面自己 |

为什么必须分开：目录属于**应用的路由命名空间**。URL 一旦由某个页面上的 `parent` 钉住，
那一页跟着它的包一起下线，目录就退回中文名拼音——`system_menu` 里旧目录行按 URL 认领不到 →
停用，`role_menu_mapping` 上的目录授权一并失效，下面所有页面从侧栏消失。页面本身没坏，
但管理员看到的是「功能没了」。这是拆包时唯一会咬人的隐式耦合：

```
系统管理  /system  10 个包 26 页 153 钮   ← 旧写法里只由 system-user 的 system/user/index.vue 钉住
基础设施  /infra    4 个包  6 页  31 钮
物联网    /iot      5 个包  9 页  53 钮
```

所以门禁分两半，都要为 0：

**A. 页面锚点只许写名字。** 每个 `.vue` 的页面锚点（文件里第一个 `v-meta` 对象，以及任何带
`parentName` / `group` 的对象）只允许 `name` / `parentName`；出现 `parent`、`path`、`hidden`、
`disabled`、`button`、`permission`、`keepAlive`、`alwaysShow`、`icon`、`order` 就报错，
并指路本包 `pages.config.json` 的 `pages`。旧名 `group` 单独报、指路 `parentName`。
按钮上的 `v-meta`（没有 `parentName` 且不是文件首个对象）不参与——按钮写 `permission` 是既有合法写法。

**B. 共享目录必须在宿主目录表登记。** 由 ≥2 个包供页面的中文目录，必须在
宿主 `ui/pages.config.json` 的 `directories` 里写 `<中文名>: '<URL>'`；未登记就报错，
点名目录 + 包清单 + 页面样例。单包独占的目录不强制登记——包不在，页面也不在，URL 不会漂。
`ui/pages.config.json` 不存在按空表处理；存在但不是合法 JSON 时只报一条，不中断判定。

验收口径：`node studio/scripts/feature-package-check/cli.mjs .` 为 0 项；再**逐个把某个包从
宿主依赖里去掉重算**，目录 URL 不变（现在由宿主目录表保证，不再依赖某一页还在不在）。

## 用法

```bash
# 在应用仓库根（含 studio/ 与 ui/）
node studio/scripts/feature-package-check/cli.mjs
bash studio/scripts/verify-submodule-pin.sh
```

两个都是只读脚本，非 0 即中断构建。CI 里已经是独立步骤（见 `.teamcity-*/settings.kts` 的
「前端静态门禁」），本仓库自身也用 `pnpm run test:feature-package` 覆盖夹具回归。

## 子模块 pin 为什么也要查

2026-11-11 的事故：父仓 `main` 的 `studio` gitlink 指向的提交没推送到共享远端。干净 agent 上
`git submodule update --init` 直接失败；本地则因为工作树里留着上一轮的文件，看起来「一切正常」。
推送顺序有硬要求：**先推 studio，再推父仓的 gitlink**。


## 新增功能包

1. 建 `studio/packages/biz/<功能>/`：`package.json`（`exports['./pages'] = './pages.ts'`）+
   `pages.ts`（`import.meta.glob('./frontend/views/**/*.{vue,tsx}')`）+ `frontend/views/<切片>/`
   （包根**不要**再套一层 `src/`：前端就是 `frontend/`，后端就是 `backend/`，没有的半边不建）；
2. 切片内自带 `shared/` 契约、`backend/` 实现、`frontend/views/` 页面与测试；对外只经
   `public.ts` 导出页面能力，前端通过 DI 使用 shared 服务；
3. 宿主 `ui/package.json` 加一条依赖，`vite.config.ts` / `tsconfig.json` 加一条别名
   （前缀相同的别名必须长的在前；当前产品与设备包别名是 `@iot-device/`）。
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
回归命令（182 TeamCity 执行）：`node --test studio/scripts/feature-package-check/index.test.mjs`。

## 第十一条为什么必须静态查

`--import` 漏掉的报错长得像「环境没装依赖」（`Cannot find package '@canvas-kernel/template'`），
但 `npm ci` 是好的，缺的只是脚本入口那一段。等 CI 跑到一半再发现，dev 与 prod 两条流水线
都已经断了；静态扫一遍 `ui/package.json` 只要几百毫秒。

判据与 Node 的实际加载顺序一致：从脚本入口**只沿相对 import** 走传递闭包（裸包名由各包自己的
`node_modules` 提供，与别名无关），闭包里出现 `studio/` 前缀的别名就要求加载器。三处边界必须有：

- `--import <值>` 的值本身也是 `.mjs`，当成入口会让「已带加载器」的脚本反判成缺加载器；
- 注释里的 `import ... from '@page-agent'` 是别名表的说明示例，不是真实引用；
- 字符串里的 `https://` 不能当行注释起点，否则其后的真实 import 被吞掉。

三处都真实误报过，夹具在 `host-scripts.test.mjs`（9 条）。另外：相对 import 解析不到真实文件时
记入 `unresolved` 取证清单，**既不算命中，也不静默当成「没有依赖」**——写这条门禁时自己的夹具
把三层目录写成两级 `../../`，闭包断在半路，断言照样全绿。

> 手写 Vite config 的脚本还有第二处要补：`resolve.alias` 要铺 `...studioAliases()`。
> 那是运行期解析，静态闭包看不见，由 `ui/scripts/verify-scada-feature-packages.mjs` 在 182 上按产物断言。
