@ui-kit-package-split @owner-frontend @status-active
Feature: ui-kit 按功能拆成最小可用包（收拢到 packages/common 四桶）

  背景：`studio/packages/common/ui-kit` 同时装着宿主端口、请求策略层、系统域 REST 契约、
  登录业务页面、演示数据、壳样式与 30 个组件，290 个源文件 / 18191 行。
  「装 ui-kit」因此既不是「装一套组件」，也不是「装一套端口」，换宿主时无法按需取舍。
  本次把它按功能拆开，让每个包有单一职责与可声明的依赖方向。

  Rule: R1 包边界：每个包只认一件事

    Scenario: R1.1 组件包不含系统域知识
      Given `ui-form-kit` / `ui-data-view` / `ui-uploader` / `ui-overlay` / `ui-icon` / `ui-compose` 已拆出
      When 扫描它们的源码与清单
      Then 不出现 `/system/*` 端点字符串，不出现 `dictType` / `userId` / `tenantId` 这类业务参数
      And 它们的 `peerDependencies` 里没有任何 `@zjarlin/system-*`
      # 证据：`node studio/scripts/naming-check/cli.mjs`（35 组件目录 / 392 组件文件全一致）

    Scenario: R1.2 端口包与传输包不 import 任何组件
      Given `ui-ports` 与 `ui-transport` 已拆出
      When 扫描两者的 `import` 语句
      Then 不出现 `.vue` 文件、`element-plus` 组件或任何 UI 组件包
      And 一个没有 Element Plus 的宿主可以只装这两个包并通过 `vue-tsc`

    Scenario: R1.2b 演示种子独立成包，不塞进端口或传输层
      Given `features/system-demo` 被 `config/axios`（`createDemoTransport`）与 `utils/dict`（`DICTIONARIES`）同时引用
      When 决定它的归属
      Then 它单独成为 `@zjarlin/ui-demo-seed`（零裸依赖纯函数）
      And `ui-transport` 与 `ui-ports` 各自 peer 依赖它，而不是把种子内联进任一方
      And 产品构建不装它时，`dataMode` 固定 `api`，两处调用改成注入的空实现

    Scenario: R1.3 瘦身后的 ui-kit 只剩装配壳
      Given 全部批次已完成
      When 列出 `packages/common/ui-kit/frontend/`
      Then 只剩 `di.ts`、`styles/theme.css`（转发 `@zjarlin/ui-theme`）与包级文档
      And 它的 `package.json` 对其它 UI 包全部是 `peerDependencies`（`workspace:*`），没有 `components/` 目录

    Scenario: R1.4 系统域内容已迁出 common
      Given `system-services`、`features/account`、`dict-tag` 已迁出
      When 扫描 `packages/common/**` 全部源码
      Then 不出现 `@ui-kit/system-services`、`components/dict-tag`、`features/account`
      And `node studio/scripts/feature-package-check/cli.mjs` 报 0 问题

  Rule: R2 依赖方向：包级图必须无环且单向

    Scenario: R2.1 组件包之间的边只允许向下
      Given 拆出的 12 个 UI 包与 1 个 `ui-demo-seed` 都在 `packages/common` 下
      When 运行 `node studio/scripts/feature-package-check/cli.mjs`
      Then 包级 SCC 为空
      And 边集里不存在 `ui-ports → ui-form-kit`、`ui-foundation → ui-compose` 这类上行边
      # 实测基线里有一处**真环**必须先断：`system-auth(account.ts/profileAccount.ts) → ui-navigation`
      # （collectCatalogDrift / MenuRecord）与 `ui-navigation(useMenuNavigation.ts) → accountState/loadProfile`。
      # 断法：会话权限契约（MenuRecord / PermissionInfo / collectCatalogDrift / accountState / loadProfile）
      # 下沉 ui-ports，两个包都只依赖端口。基线条数：2 条 + 1 条。

    Scenario: R2.1b 表单包不绑死请求单例
      Given `form-create/src/useApiSelect.tsx` 现在直接 `import request from '../../../http'`
      When 检查 `ui-form-kit` 的入边
      Then 它不出现到 `ui-transport` 的边（改为可选注入或 props 传入 fetcher）
      # 实测基线：`ui-form-kit → ui-transport` 恰有 1 条，是唯一的组件包 → 传输层直连

    Scenario: R2.2 RouteFallback 的菜单事件下沉到端口包
      Given `ui-compose` 的 `RouteFallback.vue` 需要「菜单已变更」事件
      When 检查它的 import
      Then 事件常量来自 `@zjarlin/ui-ports`，而不是 `ui-navigation`
      And `ui-compose → ui-navigation` 这条边不存在

    Scenario: R2.3 Form 的可选字段能力不构成硬依赖
      Given `ui-form-kit` 的 `componentMap` 挂 `Editor` / `UploadImg` / `UploadImgs`
      When 读取它的 `package.json`
      Then `@zjarlin/ui-editor` 与 `@zjarlin/ui-uploader` 在 `peerDependenciesMeta` 里标了 `optional: true`
      And 未安装这两个包时，对应字段渲染成占位，构建不失败

    Scenario: R2.4 既存上行边不被放大
      Given `ui-ports` 有 4 处跨包相对路径（`host/index.ts:8,9`、`host/config.ts:3,4`）
      When 检查它的引用说明符
      Then `host/index.ts:8` 改成 `@zjarlin/system-auth/port`（该包 `exports` 已有 `"./port"`）
      And 其余 3 处改成 `@zjarlin/config-center/shared` / `/active` / `/frontend/login.mjs`
      And 不出现 `../../system/...`、`../../../infra/...` 这类跨包相对路径
      # 保留的 common → system 边恰有 1 条（HOST_AUTH），按「已知例外」登记，不新增

  Rule: R3 删除与收敛：不留二份实现

    Scenario: R3.1 零引用 hook 被删除
      Given `hooks/use{Icon,ScrollTo,NProgress,Now,Table,CrudSchemas}.ts` 全仓无调用方
      When 扫描 `studio/packages` 与 `ui/`
      Then 这些文件不存在
      And 没有任何文件 import `@ui-kit/hooks/useTable` 之类的说明符
      And `utils/formRules.ts` 同样被删（唯一 import 的 `../host/i18n` 本就不存在）
      # 证据：2026-11-25 批次 0 已删 7f / 686 loc，`frontend/hooks/` 只剩 useCache.ts 与 useForm.ts
      # `grep -rn -E 'ui-kit/(hooks|utils)/(useTable|useCrudSchemas|useIcon|useScrollTo|useNProgress|useNow|formRules)'`
      #   → 无输出；`package.json` 的 `./hooks/useCrudSchemas` 与 `./hooks/useTable` 导出同时删除

    Scenario: R3.2 业务枚举不留在通用层
      Given `utils/constants.ts` 的 30 个导出里有 25 个全仓零引用（商城 / BPM / ERP / 用户类型 / 角色类型 / 定时任务）
      When 全仓检索这些标识符
      Then 结果为 0 处引用
      And `ui-foundation` 的 `constants` 只保留被真实消费的 5 个枚举
        （CommonStatusEnum / SystemMenuTypeEnum / SystemDataScopeEnum / SystemUserSocialTypeEnum / InfraApiErrorLogProcessStatusEnum）
      # 证据：批次 0 已删 25 个，文件 459 → 63 行、30 个导出 → 5 个
      # 逐名计数（排除自身与 node_modules）：CommonStatusEnum 50 处、InfraApiErrorLogProcessStatusEnum 8、
      # System{DataScope,MenuType,UserSocialType}Enum 各 5；其余 25 个名字 0 处

    Scenario: R3.3 语义不同的同族函数不合并
      Given `utils/json.ts` 的 `jsonParse` 是宽松语义（解析失败返回原串），`@zjarlin/json-kit` 的 `parseJsonText` 是严格抛错
      And `form-create/src/useApiSelect.tsx` 依赖宽松语义
      When 检查 `ui-form-kit` 的依赖
      Then `ui-form-kit` 保留自己的 `json.ts`，不改成 `@zjarlin/json-kit`
      And 没有为了「统一实现」把两处语义改成一份

    Scenario: R3.4 样式死规则只删规则不删文件
      Given `styles/page.css` 里 `.page-header` / `.page-description` / `.table-toolbar` 等四处规则全仓 0 使用
      And `.page-card` / `.page-content-wrap > .el-card__body` / `.table-actions` 仍被 `axios-configuration`、`ContentWrap`、`scada-runtime` 使用
      When 清理该文件
      Then 只删零使用的规则，保留在用的三条
      And `axios-configuration` 面板与 `ContentWrap` 外观不变
      # 证据：批次 0 已删 4 处死规则，page.css 66 → 31 行；保留 `.page-content-wrap > .el-card__body`、
      # `.page-card`（含移动端 padding）、`.table-actions`

  Rule: R4 迁移完整性：路径、清单与门禁同时改

    Scenario: R4.1 组件截图与文档跟着组件走
      Given 35 条截图用例的 `out` 硬编码了 `studio/packages/common/ui-kit/frontend/components/...`
      When 组件搬到新包
      Then `ui/scripts/component-shots/cases/catalog.mjs` 的 `out` 与 `studio/scripts/component-docs/index.mjs` 的 `COMPONENT_DIRS` 指向新路径
      And `node studio/scripts/component-docs/index.mjs` 通过（组件数不变、每张图都在自己目录）

    Scenario: R4.2 别名与类型映射同步
      Given 宿主通过 `@ui-kit` / `@zjarlin/ui-kit/*` 两条别名解析源码
      When 引入新包名
      Then `ui/vite.config.ts`、`ui/tsconfig*.json`、`studio/tsconfig.json` 与 `studio/scripts/feature-package-check/aliases.mjs` 四处同时登记
      And 精确条目（`@zjarlin/ui-foundation/types`）排在通配条目之前
      And 每个消费包的 `package.json` 声明了对应依赖（仓库内写 `workspace:*`，`peerDependenciesMeta.optional = true`）
      # 证据（批次 1）：ui-foundation 的 118 个消费文件分布在 19 个功能包 + 宿主，
      # 四处别名登记后 `feature-package-check` 的「未声明依赖」由 92 项降到 0；
      # 补声明前它逐条报 `@zjarlin/iot-alert-ui ... 但 package.json 未声明`。

    Scenario: R4.3 门禁的路径常量跟着搬
      Given `feature-package-check` 里有 `TREE_KIT_SCOPE`、`MENU_SEMANTIC_FILES` 等按目录写死的常量
      When `features/navigation` 换包
      Then 这些常量指向新位置
      And `node --test studio/scripts/feature-package-check/tests/index.test.mjs` 通过
      # 证据（批次 1）：`studio/scripts/page-symbols/adapt.mjs:162,223` 硬编码的
      # `ui-kit/frontend/utils/download.ts` 已改到 `components/ui-foundation/frontend/file/download.ts`；
      # 这两处不是门禁常量而是「页面图元导出源码」的改写锚点，漏改不报错、只静默跳过宿主文件保存桥。

    Scenario: R4.4 单批可回滚
      Given 拆包分 0–5 共六个批次
      When 只回滚其中一批
      Then 上一批结束时 `@zjarlin/ui-kit` 的旧导出仍在（本批内先加别名再删实现）
      And 不需要同时回滚消费方改动

  Rule: R5 验收：每批都要有可复现证据

    Scenario: R5.1 静态门禁每批全绿
      Given 任意一批完成
      When 运行以下命令
      Then 全部退出码为 0
      # 批次 0 实跑（2026-11-25，五个脚本全 EXIT 0）：naming-check 132 标识目录 / 35 组件目录 / 392 组件文件
      # 全一致；component-docs 33 组件 / 32 截图；feature-package-check 25 页面包 + 12 组态包 0 问题；
      # frontend-architecture 0 项；ui-kit 单测 1..91 pass 91 fail 0
      # 注意：naming-check 的包数、feature-package-check 的测试文件数随并行改动浮动（本机实测 71/259 与 69/257），
      # 判据是退出码，不把这几个计数当不变量

      ```bash
      cd /home/zjarlin/projects/water-treatment
      node studio/scripts/feature-package-check/cli.mjs
      node studio/scripts/naming-check/cli.mjs
      node studio/scripts/component-docs/index.mjs
      cd studio && node --test 'packages/common/**/tests/**/*.test.mjs'
      ```

    Scenario: R5.2 宿主类型检查与构建
      Given 批次 3 及之后组件路径已变
      When 在宿主执行
      Then `npm run typecheck` 与 `npm run build` 均成功
      And 浏览器冒烟（登录页、布局、一个使用 Form + Table 的页面）无回归

      ```bash
      cd /home/zjarlin/projects/water-treatment/ui
      npm run typecheck && npm run build
      ```

    Scenario: R5.3 拆分前后口径可比
      Given 拆分前基线已在本机取得
      When 拆分后复跑同一组命令对比
      Then 单测数只增不减（基线 `91` 条 ui-kit 用例按新包重新分布、总数不减）
      And 组件数（`33`）与自带截图组件数（`32`）不变
