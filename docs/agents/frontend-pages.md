# 前端页面来源

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 前端页面来源

- Studio 仓库只提供后端 API、OpenAPI 契约、运行时元数据（`runtime_resource`）与可复用功能包，不维护、构建或托管独立的 Web 工作台。
- 宿主前端统一使用 Vue 3。应用壳、路由装配和应用专属页面归宿主仓库的 `ui/`；legacy 的 `apps/<application>/ui` 只属于历史消费仓库布局，不是 Studio 自身的目录。
- 前端复用一律放 `packages/{biz,system,common}/<name>`（`package.json` + 页面目录 `frontend/views/`，归属见「模块归属」），宿主按 `package.json.dependencies` 发现**装了**的包，由 `pageCatalog()` 统一装配，不复制页面。**不要求 `pages.ts` / `exports['./pages']`**：页面目录本身就是发现契约，`pages.ts` 只在要收窄页面集合时才写。
- **包根按半边分，不按「每个包都要有一份齐全的目录」分**：一个功能包根下只有它真正拥有的那几块 —— `shared/`（三边可 import 的契约，以及 `shared/api.ts` 这个**API 默认实现**）、`backend/`（**只放服务端半边**：Cordis 生命周期插件、ORM / Repository / Controller / 迁移 / 进程内端口）、`frontend/`（页面与前端实现）、`tests/`、`migrations/`。**没有 `src/` 这一层**。

  - 功能包的 `frontend/` 只能依赖本包 `shared/` 和通用前端包；页面通过 `useService(sharedToken)` 取实现，禁止直接 import 本包 `backend/`、Cordis、HTTP 适配器或 PLC 实现。
  - 纯后端包 = `shared/ + backend/ + tests/`（例：`common/infra/platform-{bus,http}`、`common/infra-backend/grm-db`、`common/infra-backend/plc4x-ts`）；没有 `frontend/`，门禁不认成页面包，这不是缺陷。
  - `packages/common/infra/cordis-ext` 是通用 Cordis/Inversify DI 桥接包，采用 `backend/` + `frontend/` + `tests/` 布局。`backend/` 负责 Cordis 生命周期，`frontend/` 只把唯一解析器接入 Vue；它不替代 Cordis 插件系统，也不允许业务服务逐个调用 Vue `app.provide()`。
  - `cordis-ext` 为每个 Cordis 根 Context 创建独立的 Inversify `Container`，通过 `static provide = 'di'` 暴露 `ctx.di.get(token)`（可选能力传 `{ optional: true }`，未绑定返回 `undefined`）与 `ctx.di.getAll(token)`（无绑定返回空数组）。容器上**只有**这两个读入口：不再有 `useService` / `getOptional` / `resolve` 等同义别名，`use*` 前缀只属于 Vue 组合式函数。token 优先使用抽象类；接口契约必须导出 `symbol`，禁止业务代码散落弱类型字符串。
  - Cordis 负责插件装载与 Fiber 卸载，Inversify 负责构造函数注入和多绑定解析。`bindInstance` / `bindClass` 只返回当前 binding 的精确 disposer；注册插件必须用当前 Fiber 的 `ctx.effect(() => ctx.di.bindClass(...))` 托管它，在卸载时按 binding id `unbind`；不得把实例偷偷放入全局数组。
  - `getAll()` 无绑定返回空数组，适合实时读取驱动、协议等多实现目录；不要把结果缓存成跨插件生命周期的单例。`get()` 遇到多个绑定应保留歧义错误，不按注册顺序选第一个。模块不会扫描磁盘，宿主仍需显式 `root.plugin(InversifyBackend)` 并 import 启用功能包的 `./di` 入口。
  - `cordis-ext` 内部依赖和装饰器约定固定为 `@deepseek-ai/cordis@4.1.0`、`inversify@8.3.0`、`@inversifyjs/binding-decorators@3.0.1`、`reflect-metadata@0.2.2`；实现包保持 `experimentalDecorators: true` 与 `emitDecoratorMetadata: true`。消费方只在自己的 `package.json` 依赖 `@zjarlin/cordis-ext: workspace:*`，只使用桥接包导出的 API，不复制 Container、Service、Context augmentation 或 disposer 实现。
  - **普通业务服务的 HTTP 默认实现住 `shared/api.ts`，不住 `backend/di.ts`。** 它是「这个包对外的 API 默认实现」：只依赖本包 `shared/` 契约与 `HOST_REQUEST_CLIENT`，浏览器与 Node 两侧编译同一份代码，`exports['./di']` 指向它（`"./di": "./shared/api.ts"`）。`backend/` 的语义是服务端半边，把默认实现放进去会让 `./di` 读起来像「服务端装配」，也会诱导后来的人把「打哪个端点」的知识塞进服务端目录；`frontend-architecture-check` 的 `di-impl-in-backend` 规则因此按**文件存在**判红（`export * from '../shared/api.ts'` 包装也不行）。两条纪律：**不要**把 `shared/api.ts` 折进 `shared/index.ts`（`api.ts` 里 `class X extends Service` 依赖 `index.ts` 的抽象类，index 再 re-export 就成了 ESM 的 TDZ 环，容器装载期抛 `Cannot access 'X' before initialization`）；**不要**把某一侧的 provider 藏进另一侧。前后两侧都有 provider 的包（`common/ui-kit`、`biz/database-settings`）用包根 `di.ts` 汇合 `./shared/api.ts` 与 `./frontend/di.ts`，`exports['./di']` 保持 `"./di.ts"`。
  - **普通业务服务必须使用注解注册**：实现类在功能包的 `shared/api.ts`（API 默认实现）或 `frontend/di.ts`（前端插件）中显式 import，并用 `@Single(sharedToken)` / `@Provides(sharedToken)` 声明绑定；桥接层装载注解元数据后统一 `getAll` provider 注册项，再逐项调用 `ctx.provide`。服务名默认取 `Symbol.for(serviceName)` 的 key；只有需要特殊 Cordis 名称时才声明 `static provide`。
  - **功能包导出 `./di` 只是显式入口，不是文件系统扫描**。宿主 Vite 依赖发现器可以读取直接依赖包的 `package.json`，只导入其 `./di`；禁止 `import.meta.glob` 扫描 provider、遍历源码目录、维护每个服务的宿主 import 清单，或为每个 DI 服务写一个空 `./cordis-plugin` 只为触发 import。
  - **新增前端插件按 Spring Boot Starter 写：一个类 + `@Single(契约类)`，不改 `main.ts`。** 功能包通过 `exports["./di"]` 暴露带注解的模块，宿主只声明包依赖。不要让作者写 `export default { inject, apply }`、嵌套市场注册对象或维护宿主插件清单。裸 `@Single()` 只绑定自身，不会进入某个契约的 `getAll()`。
  - **内核插件跟着能力包走，不跟着宿主走。** 判据：绑的 token、实现、消费方是否全在同一个包里 —— 全在，就把这个 `CompiletimePlugin` 写进那个包的 `frontend/di.ts`，从包根 `di.ts` 汇合导出（形状同 `packages/biz/database-settings/di.ts`），并在 `package.json` 加 `exports["./di"]`。宿主不需要为它改**任何**装配文件：`virtual:cordis-plugins` 会为每个直接依赖包的 `exports['./di']` 生成一句副作用 import，而宿主 `ui/src/main.ts` 的第一句静态 import 就是它 —— `@Single` 在模块求值期自己登记，组合根只做一次 `getAll(CompiletimePlugin)`。**宿主 `ui/src/` 里不允许出现插件清单目录**（`cordis-plugins/`、`providers.ts`、`definitions/`），也不允许出现「只做转发」的门面文件：那等于把「加一个插件要改宿主」偷偷装回去，而漏改的症状是业务插件一个都没装上、构建与类型检查却全绿。判据是「这个包能不能独立成立」，不是「是不是虚拟模块」。反例（都曾写在宿主，现已全部下沉）：`host:request` / `host:storage` / 系统服务 / **Element Plus**（本包组件都写 `<el-*>`，语言包读 `appConfig.locale`）/ **排查工具**（开关判定 `devtoolsEnabled()` 本就在 `ui-kit/utils/devtools.ts`）/ **图标渲染**（端口、唯一消费方 `Icon.vue`、实现 `@purge-icons/generated` 的退化行为全在包内）/ **配置中心输入**（`browserSettingsPlatform`、`readBuildConfiguration`、`HOST_NETWORK_FETCH` 全在包内）→ `ui-kit/di`；插件市场 / 页面基础组件 / Vue DI 桥接 / 挂载 / **功能包装载**（`virtual:cordis-plugins` 的数组、`getAll(MarketPluginStarter)`、`installBuiltIns()` 全是市场包的知识）→ `plugin-market/di`；布局运行时 / **布局扩展**（`virtual:layout-plugins` → 市场条目）/ **插件市场入口**（市场按钮进顶栏槽位）/ **顶栏主题切换**（`ThemeToggle` 作为 `LayoutHeaderContribution` 进同一个槽位，以前写死在 `ShellHeader.vue` 模板里）/ **Vant**（移动壳的组件库）→ `layout/di`；i18n → `i18n/di`。**依赖方向只能「壳认识市场，市场不认识壳」**：`@zjarlin/plugin-market` 是 `@zjarlin/layout` 的 peer，反过来把入口插件放进市场包才是 `layout ↔ plugin-market` 成环。包里消费宿主构建期虚拟模块（`virtual:layout-plugins`、`virtual:cordis-plugins` 的**数据**）要用**动态** `await import()`，顶层 import 会让包的 DI 入口在单测 / SSR / 别的构建器里一加载就 `Cannot find module`；**唯一必须静态**的是 `virtual:cordis-plugins` 的**副作用那一半**（逐包 `import '<abs>/di'`），所以那一句留在组合根 `ui/src/main.ts`，不能挪进任何包（包在宿主之后才被求值，晚一步就是「服务名都在、容器里空的」）。包内**不得**用 `dependsOn` 指向宿主类（那是「包 → 宿主」上行边，`feature-package-check` 判红），要等 Vue 应用就绪就写 Cordis 原生 `root.plugin({ inject: ['vue-app'], apply })`（**`apply` 里读 `ctx.di` 就必须再加 `'di'`**，见本节末条）；；包之间互相 `dependsOn` 是允许的（i18n → config-center、layout → plugin-market、`final` 里的功能包装载 → 挂载应用都是这么写的）。剩下真属于宿主的只有应用壳：`App.vue` / `main.ts` / `quickstart/`（装配起点与预览壳）/ `router.ts`（路由表来自 `virtual:page-catalog` 与后端菜单）。宿主**不含浏览器内后端**：前后端分离，页面只经 HTTP 访问 `backend-ts`。
  - **阶段语义：`provide` < `before-app` < `after-app` < `final`。** `final` 是「所有 `after-app` 之后」的收尾（装载业务插件、`mount()`），用来替代「把十几个类枚举进 `dependsOn`」——每搬一个插件进能力包就得改一次清单的老问题。两个陷阱：① `apply()` 依次 `await`，同步返回即算完成，所以 `final` 里**同步读**一个由 `after-app` 建子 fiber 提供的服务会拿到 `undefined`（症状：业务插件一个都没装上，且没有报错）——要么用 `root.plugin({ inject: [...] })`，要么把服务本身提前到 `after-app` 里同步建好（`plugin-market/di` 就是两段式：服务先立，再 `inject: ['vue-app', 'di']` 塞进组件树——**子 fiber 里读 `ctx.di` 时漏写 `'di'` 的后果是「每个菜单点进去都白屏」，而不是启动失败**）；② `dependsOn` 只表达「同阶段内谁先跑」，跨阶段一律由 `phase` 表达。
  - 宿主启动步骤用 `@Single(CompiletimePlugin)`，实现 `apply(root)`，并在类上声明 `manifest`（`name` / `description` 必填；`category` / `publisher` 可省略，默认 `platform` / `内置平台`；`id` 可省略，省略时等于 `name`（`name` 是必填的字面量，压缩改不动；不要用类名派生——生产构建会把类名压成 `vo`、`SH` 这类短名），需要与显示文案解耦的机器键（`host/request`）时显式写）——这份清单就是插件市场卡片的数据源，不要再另写 `definitions/*.ts` 或第二份清单。组合根只取一次 `getAll(CompiletimePlugin)`，按 `enabled`、`dependsOn`、`phase` 批量执行。想在市场里展示、按需启停或贡献布局插槽，则用 `@Single(MarketPluginStarter)`，实现 `apply(ctx)`；发现时只登记清单，安装时 Cordis 才传入当前插件的子 Fiber 上下文。构造函数不做注册或 I/O。见[市场开发约定](../../packages/common/infra-ui/plugin-market/README.md)和[右上角插槽示例](../../packages/common/infra-ui/layout/README.md#给右上角加一个组件)。
  - `./cordis-plugin` / `./layout-plugin` 仍用于原生 Cordis 装载器或存量入口，不是新 starter 必须写的第二层。同一功能不允许再从另一入口装载；普通 DI 服务也不需要包装成插件。
  - **普通服务的最小消费代码必须长这样**：

    ```ts
    import { Single } from "@zjarlin/cordis-ext/frontend";
    import { DeviceDriver } from "../shared/index.ts";

    @Single(DeviceDriver)
    export class ModbusDriver extends DeviceDriver {
      readonly protocol = "modbus";
      readonly label = "Modbus";
    }
    ```

  - 组合根必须显式装载桥接，并在需要目录时即时读取（前端用 `InversifyUi`，后端用 `InversifyBackend`）：

    ```ts
    const root = new Context();
    await root.plugin(InversifyUi);

    const options = root.di.getAll(DeviceDriver).map((driver) => ({
      label: driver.label,
      value: driver.protocol,
    }));
    ```

  - 构造函数注入必须使用运行时存在的 token：抽象类直接用 `@multiInject(DeviceDriver)`；接口要同时导出 `interface` 和 `const DeviceLabeler = Symbol("DeviceLabeler")`，再用 `ctx.di.get(DeviceLabeler)`。不要写 `ctx.di.get<SomeInterface>()`，泛型不会生成运行时 token。
  - `@Component` / `@Single` / `@Provides` 只产生 Inversify 元数据，不会扫描磁盘。`./di` 可以直接指向实现文件，也可以是包级入口，显式导出这个包的多个注解类。由宿主导入后再初始化桥接。动态运行期 provider 若确实不是静态注解类，才使用 `ctx.di.bindClass` / `ctx.di.bindInstance`，并必须交给当前 Cordis Fiber 的 disposer；这不是普通业务服务的默认注册方式。
  - **词条与 i18n 装配只归 `@zjarlin/i18n`。** 契约在 `shared/index.ts`（`HOST_I18N = Symbol.for('host:i18n')`），三张内置表在 `frontend/messages/`（壳 / 账号 / 组件通用，键集互不重叠且有测试守着），门面在 `frontend/host.ts`（`t` / `useI18n` / `getLocale` / `createTranslator`），装配在 `frontend/di.ts` 的 `I18nCompiletimePlugin`（`phase='before-app'`，`dependsOn` 配置中心，`bindInstance(HOST_I18N, port, { cordisValue: v => v })`，再用 Cordis 原生 `inject: ['vue-app']` 装进应用）。宿主只写一句副作用 `import '@zjarlin/i18n/di'`，且必须在 `new InversifyUi()` 之前——`@Single` 在模块求值时登记，顺序反了插件静默消失，症状只有「词条全是键名」。包内**不得 import `plugin-market`**（会让 `i18n → plugin-market → ui-kit → i18n` 成环，类型边也算边），装进 Vue 应用只能走 `inject: ['vue-app']`。
  - **`@ui-kit/locales`、`@ui-kit/locales/*`、`@ui-kit/features/account/messages`、`@zjarlin/ui-kit/shared/i18n` 已退役，不得复活。** ui-kit 不保留任何 i18n 转发层（与 `@ui-kit/utils/tree` → `@zjarlin/tree-kit` 同一条政策）：转发会让同一个符号有两条 import 路径，两处各自演进后症状是「页面的 `t` 与宿主绑定的 `t` 是两份表」。页面与功能包统一改用 `@zjarlin/i18n/host` / `/shared` / `/messages` / `/flatten`；功能包自己的文案留在功能包里，装载时 `ctx.get('host:i18n').registerMessages(flattenMessages(...))` 并入，公共包不反向依赖 `biz/`。约定全文见 [i18n AGENTS.md](../../packages/common/infra-ui/i18n/AGENTS.md)。
  - `vue-i18n` 必须与宿主**精确同版本**（本仓 `9.10.2`）。错配的症状不是类型错误，而是运行期 `Export named 'create' not found`（`@intlify/shared` 双份）；新包声明 peer 时照抄宿主 `ui/package.json` 的那个精确版本，不写 `^`。
  - 纯前端包 = `frontend/`（例：`common/ui-kit`、`biz/scada-kernel`）。
  - 带页面的包 = `frontend/views/**`（`pages.ts` 可选，要收窄页面集合时才写）。`permission-meta` 的 `discoverPagePackages` 仍兼容历史布局 `src/views/**`（存量项目迁移期），但**本仓 47 个包已全部是 `frontend/views`，不要再新开 `src/`**；`component` 一律相对页面目录推导，与后端菜单 `component` 逐字对应。

- 与业务数据源无关的通用组件必须下沉 `packages/common/*`，不得在宿主 `ui/` 与 Studio 各留一份；业务特化接口不修改通用组件，按 `packages/vue-component-convention.md` 的 `h(Generic, mergeProps(useAttrs(), derived), useSlots())` 格式透传 attrs 与 slots。
- 后端复用一律放 `packages/{biz,system,common}/<name>/backend`（归属见「模块归属」）。历史「全栈库」已拆开：`full-stack-scada` → `biz/scada` + `biz/scada-ui`；`biz/site` 与 `biz/iot-workorder` 已整体删除（它们只靠编译期生成器产出实体，退役生成链后无法编译），官网管理页面由 official-app 自有前端承担，不回迁 Studio 包。
- 功能包内的 `ui` 只存放可被宿主 Vue 工程消费的页面、API 和注册元数据，不得自行引入第二套应用壳或静态资源服务器。
- 修改后端传输模型或端点时同步生成并校验 OpenAPI；具体客户端生成和页面构建由宿主 Vue 工程负责，Studio 构建链不得恢复前端打包插件。
