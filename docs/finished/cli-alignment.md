# CLI 初始化对齐：已完成阶段

> 注（2026-11-12）：文中的 codeStudioSync / refreshCodeStudioMetadata 与元数据代码生成器已全部下线，仅作历史记录保留。
> 注（2026-11-14）：`packages/common/cli` 整体删除（`init` / `add app` / `generate pipeline`、admin-shell 与 desktop 模板、npm 发布工作流）。
> 下文所有 `packages/common/cli/**` 路径均已不存在，仅作历史记录保留。

> 已归档：2026-11-04。来源：`studio/packages/common/cli/ALIGNMENT.md`（该文件已随 CLI 删除）。
> 完成范围：应用壳能力、元数据命令、IoT 预设与打包入口的历史实现。保留原始证据及其限制，不代表本次重新验收。
> 默认不再跟进；原「活动文档」`packages/common/cli/ALIGNMENT.md` 已随 CLI 删除，不再有剩余事项。

目标：让 `code-studio` 初始化出的工程逐步对齐真实 IoT 应用的通用能力，同时把 IoT 领域能力做成可选装配。计划分阶段推进，每阶段都要求源码改动加运行验证，不接受只改源码就宣称完成。

## 阶段 1：应用壳通用能力对齐

对齐两份 Vue 壳的行为差异，收敛到 CLI 模板，避免继续分叉。

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 登录令牌自动续期 | 已完成 | 401 触发一次刷新并原样重放；并发请求共享同一次刷新；刷新失败保留原始错误。 |
| 真实字典加载 | 已完成 | API 模式登录后请求 `/system/dict-data/simple-list` 覆盖演示枚举；演示模式不请求。 |
| 路由权限裁剪 | 已完成 | 后端菜单决定可访问路由，未授权地址回首页；隐藏子页跟随所属分组授权。 |
| 页面缓存 keepAlive | 已完成 | 菜单 `keepAlive:false` 的页面禁用缓存，其余保持原有缓存策略。 |

## 阶段 2：真实业务模块全栈闭环

用真实元数据生成“分类树 + 业务表”模块，贯通 Flyway → API → Vue 页面 → 菜单权限，并在新初始化工程完成浏览器增删改查与重启后数据保留验证。当前 `add library` 只生成空元数据骨架，两个业务示例仍是浏览器本地数据。

已完成部分：

- 修复 `add library` / 伴生库 `module.yaml` 缺少平台依赖的问题。此前生成的库没有持久化、DI、CRUD 与 HTTP 契约模板，元数据生成的实体、Service 和 Controller 无法编译。现在源码模式生成 persistence + code-studio + dependency-injection + http-contract 模板，并带上 `platform-crud`、`lowcode-runtime`、`audit-model`、`web-runtime`、`dictionary/translation` 依赖与 Koin 编译插件；published 模式改用平台 BOM 坐标，避免被判成混合模式。
- 用真实元数据在 demo 工程生成“示例分类（左树）+ 示例记录（右表）”模型，`codeStudioSync` 产出可编译的实体、Service 与 Controller，`build -m demo-lib` 通过。
- 打通元数据到运行时的完整链路：贡献者模型通过 `db/studio/migration` 的 SQL 写入 Studio 元数据 schema（快照 JSON 本身不会被运行时导入），`generate-frontend` 产出左树右表页面与菜单迁移，`generateCodeStudioMigration` 产出建表 DDL。
- 修复 CLI 生成壳的两处消费缺口：`src/router.ts` 现在扫描 `src/views/generated`，ESLint/Prettier 忽略生成目录，避免生成页面无法路由或被误报。
- 修复前端编译器左树右表下拉命令缺少类型注解，生成页面无法通过 TypeScript 类型检查的问题。
- 真实浏览器验收：生成页面加载真实分类树与记录表，浏览器新建记录后数据库落库，菜单、查询、分页均使用真实后端接口。

已提供的入口与既定边界：

- 前端生成已有 CLI 入口：`code-studio generate frontend <app> --models <modelCode...>` 调用 Studio `generate-frontend`，写入页面与菜单迁移，并校验目标目录必须是应用自己的 `src/views`。
- 元数据入库仍走贡献者 `db/studio/migration` SQL；DDL 仍由 `generateCodeStudioMigration` 产出候选后人工审核固化，属于设计选择而非缺口。

## 阶段 2 追加：元数据 authoring 升级为 CLI 子命令

把 demo 从“手写 author 脚本 + 手写 baseline SQL”升级为 CLI 原生命令，快照与运行时 SQL 同源生成。

- `code-studio add model <module> <modelCode> --table <name> --field <name:Type[:option=value]...> [--query <field:Operator[:ValueType]>] [--tree] [--tree-model <modelCode>] [--path <route>] [--no-menu]`：向贡献者快照追加实体模型，并写出 Studio 元数据迁移（`lowcode_model`、`lowcode_field`、`lowcode_query`、`lowcode_query_condition`）。首次写入时同时创建 `lowcode_definition`、`library_definition` 和 `library_feature`，避免外键失败。
- `code-studio add dto <module> <dtoCode> --kind INPUT|OUTPUT|STRUCTURE|VIEW --field <name:Type[:required]> [--source-model <modelCode>]`：追加 DTO 并写出 `lowcode_dto` 迁移。
- 字段类型限定为 `String`、`Int`、`Long`、`Boolean`、`Double`、`BigDecimal`、`LocalDate`、`LocalDateTime`、`LocalTime`，同时映射到 Kotlin 持久化类型、API 契约类型和 DTO 限定名；选项支持 `required`、`hidden`、`noform`、`nolist`、`key`、`dict`、`control`、`label`、`max`。
- 迁移时间戳由已有迁移推导，保证单调递增；`CODE_STUDIO_METADATA_TIME` 可注入固定时间用于可重复生成。
- demo-lib 元数据已用这三条命令重新生成，替换手写 baseline；`codeStudioSync` 产出实体/Service/Controller，`build -m demo-lib` 与 `build -m demo` 通过，运行后 Studio 注册 2 个模型、1 个 DTO 与 2 个运行时契约，`/demo/category/tree`、`/demo/record/page` 走真实数据。
- 测试：CLI 146/146，含字段解析、标识符转换、模型/DTO 构建、快照往返、迁移时间戳、迁移 SQL 内容，以及 `add model`/`add dto` 端到端与错误路径用例。

## 阶段 3：IoT 领域能力可选装配

将 IoT 业务、协议与生命周期整理为可选装配能力，保留平台与业务库职责边界。真实 IoT 宿主包含 `biz-project`、`iot`、多协议驱动、采集运行时与模拟器生命周期；这些不应默认塞进通用脚手架。

已完成：

- 新增 `--preset none|iot`（默认 `none`），只作用于 `init --app` 与 `add app`；非法值与错误位置都会拒绝。
- `iot` 预设为应用 `module.yaml` 追加 `//studio/lib/biz/biz-project`、`//studio/lib/biz/iot`、`impl-iot-modbus/s7/sixin/xunrao`、`protocol-reader`、`//studio/lib/system/area`，并在 contributor `requires` 里登记 `biz-project`、`iot`、`system-area`。
- 预设追加 `//studio/lib/biz/iot/impl-iot-ktor`：`CollectionStarter`（采集调度）与 `IotKtorModule` 装配由 lib 提供；设备模拟器统一采用独立部署的 ProtoForge，不再内置模拟协议服务器。协议与业务规则都在 `//studio/lib/biz/iot`（业务聚合与协议驱动同目录），宿主只选择模块和配置。
- 验证：`--preset iot` 初始化出的工程 `build -m <app>` 通过；实际启动 462 个 Koin 定义，PLC 驱动（modbus-tcp/rtu/ascii、s7、opcua）注册，迁移创建 73 张 `iot_*` 表，Studio 注册 29 个 `iot*` 模型与运行时契约，`/admin-api/iot/device/page` 返回真实鉴权边界。CLI 测试新增预设用例。

## 阶段 4：交付流程

初始化对应的构建、部署与运行检查流程，对齐真实 IoT 应用已有的打包部署配置。

已完成：

- 发布链路不按应用复制：`flat` 布局只生成 `scripts/` 薄封装，编排/发行/验收/回滚由 `studio/scripts/deploy` 唯一提供；`legacy` 布局保留应用自带 `docker-compose.yml` 以兼容旧工作区。
- 新增 `code-studio package <app>`：调用 `kotlin package -f executable-jar` 打包，校验目标必须是 `jvm/app`，并把产物绝对路径写入 `.run/<app>-artifact.path` 供 compose 挂载。
- 验证：对 demo 应用执行 `package demo` 产出 `demo-jvm-executable.jar`（约 101 MB）并记录路径；用 `KTOR_ENV=prod`、`STUDIO_ENABLED=false` 直接运行该 JAR，`/admin-api/actuator/health` 返回 200。CLI 测试新增 compose 内容与 `package` 模块类型校验用例。
