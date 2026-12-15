// 别名来源与各应用的 `vite.config.ts` / `tsconfig.json` 一致；换宿主只需换这张表。
// 顺序有意义：字符串前缀相同的别名必须长的在前（`@iot-alert/` 先于 `@iot-device/`）。
export const DEFAULT_ALIASES = [
  // 功能包源码别名（一个功能一个包）
  ['@iot-alert/', 'studio/packages/biz/iot/iot-alert/frontend/'],
  ['@iot-driver/', 'studio/packages/biz/iot/iot-driver/frontend/'],
  ['@iot-data/', 'studio/packages/biz/iot/iot-data/frontend/'],
  ['@iot-device/', 'studio/packages/biz/iot/iot-device/frontend/'],
  // 组态功能包：12 个能力包 + 素材包在前、装配壳 `@scada/` 在最后（前缀相同的必须长的在前）。
  ['@zjarlin/scada-evaluator/', 'studio/packages/biz/scada/scada-evaluator/'],
  ['@scada-kernel/', 'studio/packages/biz/scada/scada-kernel/frontend/'],
  ['@scada-host/', 'studio/packages/biz/scada/scada-host/frontend/'],
  ['@scada-widgets/', 'studio/packages/biz/scada/scada-widgets/frontend/'],
  ['@scada-symbols/', 'studio/packages/biz/scada/scada-symbols/frontend/'],
  ['@scada-fbd/', 'studio/packages/biz/scada/scada-fbd/frontend/'],
  ['@scada-cad/', 'studio/packages/biz/scada/scada-cad/frontend/'],
  ['@scada-editor/', 'studio/packages/biz/scada/scada-editor/frontend/'],
  ['@scada-agent/', 'studio/packages/biz/scada/scada-agent/frontend/'],
  ['@scada-3d/', 'studio/packages/biz/scada/scada-3d/frontend/'],
  // 素材包：不是功能包（只有文件，没有 frontend/），别名指向包根 ——
  // 浏览器侧按 `@scada-resource/glb/**` 与 `@scada-resource/specs/targets.json?raw` 取用。
  ['@scada-resource/', 'studio/packages/biz/scada/scada-resource/'],
  ['@scada-flow/', 'studio/packages/biz/scada/scada-flow/frontend/'],
  ['@scada-runtime/', 'studio/packages/biz/scada/scada-runtime/frontend/'],
  ['@scada/', 'studio/packages/biz/scada/scada-ui/frontend/'],
  // 平台源码浅别名：组态各包按它引用画布内核。
  // 页面助手（`@page-agent`）已并入 `system-agent`，组态包改按包名入口引用，浅别名退役。
  ['@canvas-kernel/', 'studio/packages/common/components/canvas-kernel/frontend/'],
  // 共享层
  ['@zjarlin/ui-overlay/dialog', 'studio/packages/common/components/ui-overlay/frontend/dialog/Dialog.vue'],
  ['@zjarlin/ui-overlay/drawer', 'studio/packages/common/components/ui-overlay/frontend/drawer/Drawer.vue'],
  ['@zjarlin/ui-overlay/tooltip', 'studio/packages/common/components/ui-overlay/frontend/tooltip/Tooltip.vue'],
  ['@zjarlin/ui-overlay/context-menu', 'studio/packages/common/components/ui-overlay/frontend/context-menu/index.ts'],
  ['@zjarlin/ui-overlay/backtop', 'studio/packages/common/components/ui-overlay/frontend/backtop/Backtop.vue'],
  ['@zjarlin/ui-overlay/brand-icon', 'studio/packages/common/components/ui-overlay/frontend/brand-icon/BrandIcon.vue'],
  ['@zjarlin/ui-overlay/x-button', 'studio/packages/common/components/ui-overlay/frontend/x-button/index.ts'],
  ['@zjarlin/ui-overlay/', 'studio/packages/common/components/ui-overlay/frontend/'],
  ['@zjarlin/ui-foundation/vue/visibility-polling', 'studio/packages/common/components/ui-foundation/frontend/vue/use-visibility-polling.ts'],
  ['@zjarlin/ui-theme/theme.css', 'studio/packages/common/infra-ui/ui-theme/styles/theme.css'],
  ['@zjarlin/ui-theme/', 'studio/packages/common/infra-ui/ui-theme/styles/'],
  ['@zjarlin/ui-compose/auth', 'studio/packages/common/components/ui-compose/frontend/components/high-level/auth/Auth.vue'],
  ['@zjarlin/ui-compose/card-matrix', 'studio/packages/common/components/ui-compose/frontend/components/high-level/card-matrix/CardMatrix.vue'],
  ['@zjarlin/ui-compose/content-card', 'studio/packages/common/components/ui-compose/frontend/components/high-level/content-card/ContentCard.vue'],
  ['@zjarlin/ui-compose/content-wrap', 'studio/packages/common/components/ui-compose/frontend/components/high-level/content-wrap/ContentWrap.vue'],
  ['@zjarlin/ui-compose/detail-workspace-panel', 'studio/packages/common/components/ui-compose/frontend/components/high-level/detail-workspace-panel/DetailWorkspacePanel.vue'],
  ['@zjarlin/ui-compose/detail-workspace-panel/registry', 'studio/packages/common/components/ui-compose/frontend/components/high-level/detail-workspace-panel/registry.ts'],
  ['@zjarlin/ui-compose/page-components', 'studio/packages/common/components/ui-compose/frontend/page-components.ts'],
  ['@zjarlin/ui-compose/', 'studio/packages/common/components/ui-compose/frontend/'],
  ['@zjarlin/ui-form-kit/form', 'studio/packages/common/infra-ui/ui-form-kit/frontend/form/index.ts'],
  ['@zjarlin/ui-form-kit/form-create', 'studio/packages/common/infra-ui/ui-form-kit/frontend/form-create/index.ts'],
  ['@zjarlin/ui-form-kit/form-dialog', 'studio/packages/common/infra-ui/ui-form-kit/frontend/form-dialog/FormDialog.vue'],
  ['@zjarlin/ui-form-kit/search', 'studio/packages/common/infra-ui/ui-form-kit/frontend/search/Search.vue'],
  ['@zjarlin/ui-form-kit/input-password', 'studio/packages/common/infra-ui/ui-form-kit/frontend/input-password/InputPassword.vue'],
  ['@zjarlin/ui-form-kit/tree-cascader', 'studio/packages/common/infra-ui/ui-form-kit/frontend/tree-cascader/TreeCascader.vue'],
  ['@zjarlin/ui-form-kit/', 'studio/packages/common/infra-ui/ui-form-kit/frontend/'],
  ['@zjarlin/ui-editor/editor', 'studio/packages/common/components/ui-editor/frontend/editor/index.ts'],
  ['@zjarlin/ui-editor/', 'studio/packages/common/components/ui-editor/frontend/'],
  ['@zjarlin/ui-map-picker/map', 'studio/packages/common/components/ui-map-picker/frontend/map/Map.vue'],
  ['@zjarlin/ui-map-picker/map/', 'studio/packages/common/components/ui-map-picker/frontend/map/'],
  ['@zjarlin/ui-uploader/upload-file', 'studio/packages/common/components/ui-uploader/frontend/upload-file/index.ts'],
  ['@zjarlin/ui-uploader/useUpload', 'studio/packages/common/components/ui-uploader/frontend/upload-file/src/useUpload.ts'],
  ['@zjarlin/ui-uploader/cropper', 'studio/packages/common/components/ui-uploader/frontend/cropper/index.ts'],
  ['@zjarlin/ui-uploader/', 'studio/packages/common/components/ui-uploader/frontend/'],
  ['@zjarlin/ui-data-view/table', 'studio/packages/common/infra-ui/ui-data-view/frontend/table/index.ts'],
  ['@zjarlin/ui-data-view/pagination', 'studio/packages/common/infra-ui/ui-data-view/frontend/pagination/Pagination.vue'],
  ['@zjarlin/ui-data-view/descriptions', 'studio/packages/common/infra-ui/ui-data-view/frontend/descriptions/index.ts'],
  ['@zjarlin/ui-data-view/qrcode', 'studio/packages/common/infra-ui/ui-data-view/frontend/qrcode/Qrcode.vue'],
  ['@zjarlin/ui-data-view/image-viewer', 'studio/packages/common/infra-ui/ui-data-view/frontend/image-viewer/index.ts'],
  ['@zjarlin/ui-data-view/error', 'studio/packages/common/infra-ui/ui-data-view/frontend/error/Error.vue'],
  ['@zjarlin/ui-data-view/', 'studio/packages/common/infra-ui/ui-data-view/frontend/'],
  ['@zjarlin/navigation/menu', 'studio/packages/common/infra-ui/navigation/frontend/components/navigation-menu/index.ts'],
  ['@zjarlin/navigation/menu/', 'studio/packages/common/infra-ui/navigation/frontend/components/navigation-menu/'],
  ['@zjarlin/ui-icon/icon', 'studio/packages/common/components/ui-icon/frontend/icon/index.ts'],
  ['@zjarlin/ui-icon/icon/', 'studio/packages/common/components/ui-icon/frontend/icon/'],
  ['@zjarlin/ui-icon/icon-select', 'studio/packages/common/components/ui-icon/frontend/icon-select/IconSelect.vue'],
  ['@zjarlin/ui-icon', 'studio/packages/common/components/ui-icon/frontend/index.ts'],
  ['@zjarlin/ui-ports/host', 'studio/packages/common/infra-ui/ui-ports/frontend/host/index.ts'],
  ['@zjarlin/ui-ports/host/', 'studio/packages/common/infra-ui/ui-ports/frontend/host/'],
  ['@zjarlin/ui-ports/di', 'studio/packages/common/infra-ui/ui-ports/di.ts'],
  ['@zjarlin/ui-ports/shared/', 'studio/packages/common/infra-ui/ui-ports/shared/'],
  ['@zjarlin/ui-ports/', 'studio/packages/common/infra-ui/ui-ports/'],
  // 国际化包：与 ui-kit 同形态 —— 前缀指到 `frontend/`，`shared/` 单列一条精确别名。
  // 包根指向 `frontend/` 而不是包目录：`@zjarlin/i18n/host` 这类具名子入口在
  // `frontend/` 下，指到包根会被拼成不存在的 `common/i18n/host`（门禁与 Node 都报解析不到）。
  ['@zjarlin/i18n/shared', 'studio/packages/common/infra-ui/i18n/shared/index.ts'],
  ['@zjarlin/i18n/', 'studio/packages/common/infra-ui/i18n/frontend/'],
  ['@zjarlin/i18n', 'studio/packages/common/infra-ui/i18n/frontend/index.ts'],
  // 树工具包：`shared/` 是它的唯一入口，页面与 ui-kit 都按包名 + `/shared` 引用。
  // 精确条目同样要有：`@zjarlin/tree-kit` 是包清单里的 `.` 导出，缺了会在 Node 侧变成裸包名。
  ['@zjarlin/tree-kit/', 'studio/packages/common/infra/tree-kit/'],
  ['@zjarlin/tree-kit', 'studio/packages/common/infra/tree-kit/shared/index.ts'],
  // 时间 / 标量两个纯函数包与 tree-kit 同形：唯一入口是 `shared/`，精确条目同样要写，
  // 否则 `@zjarlin/date-kit` / `@zjarlin/scalar-kit` 在 Node 侧会退化成裸包名。
  ['@zjarlin/date-kit/', 'studio/packages/common/infra/date-kit/'],
  ['@zjarlin/date-kit', 'studio/packages/common/infra/date-kit/shared/index.ts'],
  ['@zjarlin/scalar-kit/', 'studio/packages/common/infra/scalar-kit/'],
  ['@zjarlin/scalar-kit', 'studio/packages/common/infra/scalar-kit/shared/index.ts'],
  // 平台线协议（`@zjarlin/platform-http-contract/shared`）：租户请求头名与平台错误语义住在这里，
  // 出站（`ui-kit/config/axios`、请求策略层）与入站（`system-auth` 的 `parseTenantHeaders`）
  // 必须从同一个符号取。**零依赖、零 Node 类型**，浏览器可以直接 import。
  ['@zjarlin/platform-http-contract/', 'studio/packages/common/infra/platform-http-contract/'],
  // 线协议编解码（`@zjarlin/platform-wire/backend`）：multipart / Ktor 解码 / 数字保真。
  // 只依赖 `json-kit`，不认识路由与请求对象；`backend/` 半边用 `types:[bun]`，不进浏览器。
  ['@zjarlin/platform-wire/', 'studio/packages/common/infra/platform-wire/'],
  // 路由框架本身（`defineHttpPlugin` 等）。`backend/` 只服务服务端，浏览器侧不该出现。
  // 精确条目先于通配：`shared/` 是迁移期只做转发的 shim，不登记就会被拼成目录再靠后缀试解析。
  ['@zjarlin/platform-http/shared', 'studio/packages/common/infra/platform-http/shared/index.ts'],
  ['@zjarlin/platform-http/', 'studio/packages/common/infra/platform-http/'],
  // 日志契约（`@zjarlin/platform-logger`）：档位 / 记录形状 / 安全序列化住 `shared/`，
  // 后端落点住 `backend/`（stdout），浏览器落点住 `frontend/`（console）。
  // 三条精确条目都要有：`shared` 与 `console` 是真正被 import 的入口，
  // 只写通配会让它们被拼成不存在的 `platform-logger/shared`（目录）再靠后缀试解析。
  ['@zjarlin/platform-logger/shared', 'studio/packages/common/infra/platform-logger/shared/index.ts'],
  ['@zjarlin/platform-logger/console', 'studio/packages/common/infra/platform-logger/frontend/index.ts'],
  ['@zjarlin/platform-logger/', 'studio/packages/common/infra/platform-logger/'],
  // UI 底座：`ui-kit` 里与组件无关的纯函数/类型已按职责拆进独立包（value/style/time/file/log/
  // vue/enum/types）。精确条目要排在通配之前 —— `types` 是目录入口，落到 `frontend/*`
  // 会被拼成 `frontend/types` 再由后缀试解析，多一层隐式约定。
  ['@zjarlin/ui-foundation/types', 'studio/packages/common/components/ui-foundation/frontend/types/index.ts'],
  ['@zjarlin/ui-foundation/', 'studio/packages/common/components/ui-foundation/frontend/'],
  ['@zjarlin/online-openapi-ui/', 'studio/packages/common/components/online-openapi/frontend/'],
  ['@zjarlin/online-openapi-ui', 'studio/packages/common/components/online-openapi/frontend/index.ts'],
  // 运行期插件装载的机制层（解析锚点 + 双 Fiber 条目 + 配置 diff）：默认入口是同构那一半，
  // 浏览器与后端都能按包名引用，所以这里只需要一条别名 + 一条 provider。
  ['@zjarlin/plugin-loader/', 'studio/packages/common/infra/plugin-loader/'],
  ['@zjarlin/plugin-loader', 'studio/packages/common/infra/plugin-loader/shared/index.ts'],
  ['@studio/', 'studio/packages/'],
  // 宿主
  ['@/', 'ui/src/']
]

/** 包名 -> 源码别名前缀，用于「用了别人的别名却没声明依赖」。 */
export const PACKAGE_PROVIDERS = [
  ['@studio/common/devtools/', '@zjarlin/devtools'],
  ['@studio/common/element-picker/', '@zjarlin/element-picker'],
  ['@zjarlin/devtools/', '@zjarlin/devtools'],
  ['@zjarlin/element-picker/', '@zjarlin/element-picker'],
  ['@zjarlin/i18n/shared', '@zjarlin/i18n'],
  ['@zjarlin/i18n/', '@zjarlin/i18n'],
  ['@zjarlin/i18n', '@zjarlin/i18n'],
  ['@zjarlin/tree-kit/', '@zjarlin/tree-kit'],
  ['@zjarlin/tree-kit', '@zjarlin/tree-kit'],
  ['@zjarlin/date-kit/', '@zjarlin/date-kit'],
  ['@zjarlin/date-kit', '@zjarlin/date-kit'],
  ['@zjarlin/scalar-kit/', '@zjarlin/scalar-kit'],
  ['@zjarlin/scalar-kit', '@zjarlin/scalar-kit'],
  ['@zjarlin/platform-http-contract/', '@zjarlin/platform-http-contract'],
  ['@zjarlin/platform-http/shared', '@zjarlin/platform-http'],
  ['@zjarlin/platform-http/', '@zjarlin/platform-http'],
  ['@zjarlin/platform-wire/', '@zjarlin/platform-wire'],
  ['@zjarlin/platform-logger/shared', '@zjarlin/platform-logger'],
  ['@zjarlin/platform-logger/console', '@zjarlin/platform-logger'],
  ['@zjarlin/platform-logger/', '@zjarlin/platform-logger'],
  ['@zjarlin/plugin-loader/', '@zjarlin/plugin-loader'],
  ['@zjarlin/plugin-loader', '@zjarlin/plugin-loader'],
  ['@zjarlin/ui-icon/', '@zjarlin/ui-icon'],
  ['@zjarlin/ui-icon', '@zjarlin/ui-icon'],
  ['@zjarlin/ui-overlay/', '@zjarlin/ui-overlay'],
  ['@zjarlin/ui-overlay', '@zjarlin/ui-overlay'],
  ['@zjarlin/ui-data-view/', '@zjarlin/ui-data-view'],
  ['@zjarlin/ui-data-view', '@zjarlin/ui-data-view'],
  ['@zjarlin/ui-form-kit/', '@zjarlin/ui-form-kit'],
  ['@zjarlin/ui-form-kit', '@zjarlin/ui-form-kit'],
  ['@zjarlin/ui-uploader/', '@zjarlin/ui-uploader'],
  ['@zjarlin/ui-uploader', '@zjarlin/ui-uploader'],
  ['@zjarlin/ui-editor/', '@zjarlin/ui-editor'],
  ['@zjarlin/ui-editor', '@zjarlin/ui-editor'],
  ['@zjarlin/ui-map-picker/', '@zjarlin/ui-map-picker'],
  ['@zjarlin/ui-map-picker', '@zjarlin/ui-map-picker'],
  ['@zjarlin/ui-compose/', '@zjarlin/ui-compose'],
  ['@zjarlin/ui-compose', '@zjarlin/ui-compose'],
  ['@zjarlin/ui-ports/', '@zjarlin/ui-ports'],
  ['@zjarlin/ui-ports', '@zjarlin/ui-ports'],
  ['@zjarlin/ui-theme/', '@zjarlin/ui-theme'],
  ['@zjarlin/navigation/', '@zjarlin/navigation'],
  ['@zjarlin/navigation', '@zjarlin/navigation'],
  ['@zjarlin/layout/', '@zjarlin/layout'],
  ['@zjarlin/layout', '@zjarlin/layout'],
  ['@zjarlin/ui-foundation/', '@zjarlin/ui-foundation'],
  ['@zjarlin/ui-foundation', '@zjarlin/ui-foundation'],
  ['@zjarlin/online-openapi-ui/', '@zjarlin/online-openapi-ui'],
  ['@zjarlin/online-openapi-ui', '@zjarlin/online-openapi-ui'],
  ['@iot-alert/', '@zjarlin/iot-alert-ui'],
  ['@iot-driver/', '@zjarlin/iot-driver-ui'],
  ['@iot-data/', '@zjarlin/iot-data-ui'],
  ['@iot-device/', '@zjarlin/iot-device-ui'],
  ['@zjarlin/scada-evaluator/', '@zjarlin/scada-evaluator'],
  ['@scada-kernel/', '@zjarlin/scada-kernel'],
  ['@scada-host/', '@zjarlin/scada-host'],
  ['@scada-widgets/', '@zjarlin/scada-widgets'],
  ['@scada-symbols/', '@zjarlin/scada-symbols'],
  ['@scada-fbd/', '@zjarlin/scada-fbd'],
  ['@scada-cad/', '@zjarlin/scada-cad'],
  ['@scada-editor/', '@zjarlin/scada-editor'],
  ['@scada-agent/', '@zjarlin/scada-agent'],
  ['@scada-3d/', '@zjarlin/scada-3d'],
  ['@scada-resource/', '@zjarlin/scada-resource'],
  ['@scada-flow/', '@zjarlin/scada-flow'],
  ['@scada-runtime/', '@zjarlin/scada-runtime'],
  ['@scada/', '@zjarlin/scada-ui'],
  ['@canvas-kernel/', '@zjarlin/canvas-kernel'],
]
