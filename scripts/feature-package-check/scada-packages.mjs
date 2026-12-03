// SCADA 组态功能包的目录映射与别名表（唯一事实来源）。
//
// 为什么要在门禁里放这张表：`scada-ui` 曾经一个包同时装着场景模型、画布编辑器、图元作者、
// 图元插件、FBD、CAD、三维、流程画布与运行器，`graphics/` 里 177 个文件互相穿引用，
// 「按目录拆」只会把循环拆到包外。这里把「老路径 → 功能包」固化成数据，迁移脚本、
// 门禁（跨包相对引用 / 包级成环）与文档都读同一份，避免三处各写一套判断。
//
// 依赖方向（只允许向下，违反即门禁报错）：
//   scada-kernel（纯模型 / 协议）← scada-host（宿主端口 / 取数）← 各功能包 ← scada-ui（装配）
//   scada-editor → scada-symbols / scada-fbd / scada-cad / scada-widgets / scada-agent
//   scada-agent  → scada-3d / scada-cad / scada-kernel
export const SCADA_PACKAGES = [
  { dir: 'biz/scada/scada-kernel', name: '@zjarlin/scada-kernel', alias: '@scada-kernel/', title: '场景模型、图元目录与纯协议' },
  { dir: 'biz/scada/scada-host', name: '@zjarlin/scada-host', alias: '@scada-host/', title: '宿主端口、请求客户端与取数适配' },
  { dir: 'biz/scada/scada-widgets', name: '@zjarlin/scada-widgets', alias: '@scada-widgets/', title: '图元插件（仪表、控件、表单、图表）' },
  { dir: 'biz/scada/scada-symbols', name: '@zjarlin/scada-symbols', alias: '@scada-symbols/', title: '图元作者、图元库与资产历史' },
  { dir: 'biz/scada/scada-fbd', name: '@zjarlin/scada-fbd', alias: '@scada-fbd/', title: '功能块图引擎与呈现' },
  { dir: 'biz/scada/scada-cad', name: '@zjarlin/scada-cad', alias: '@scada-cad/', title: 'CAD 导入与预览' },
  { dir: 'biz/scada/scada-editor', name: '@zjarlin/scada-editor', alias: '@scada-editor/', title: '画面编辑器画布与属性面板' },
  { dir: 'biz/scada/scada-agent', name: '@zjarlin/scada-agent', alias: '@scada-agent/', title: '画布 AI 助手工具编排' },
  { dir: 'biz/scada/scada-3d', name: '@zjarlin/scada-3d', alias: '@scada-3d/', title: '文字生成三维场景' },
  { dir: 'biz/scada/scada-flow', name: '@zjarlin/scada-flow', alias: '@scada-flow/', title: '流程画布' },
  { dir: 'biz/scada/scada-runtime', name: '@zjarlin/scada-runtime', alias: '@scada-runtime/', title: '图纸运行器与发布页' },
  // 装配壳：只保留工作台、发布对话框与模块入口，装它一个就把上面全部能力装上。
  { dir: 'biz/scada/scada-ui', name: '@zjarlin/scada-ui', alias: '@scada/', title: '组态装配壳（工作台与模块入口）' }
]

// 老路径前缀（相对 `scada-ui/src`）→ 目标包目录名。按顺序匹配，先精确文件、再目录前缀。
export const SCADA_PACKAGE_RULES = [
  ['biz/scada/scada-kernel', [
    'runtime/',
    'types/',
    'graphics/scene-core', 'graphics/scene.d', 'graphics/scene.mjs', 'graphics/scene.test',
    'graphics/catalog', 'graphics/runtime.mjs', 'graphics/runtime.d', 'graphics/runtime-state',
    'graphics/decoration', 'graphics/input', 'graphics/events', 'graphics/keyboard',
    'graphics/text-fit', 'graphics/selection-anchor', 'graphics/selection-edit',
    'graphics/capabilities', 'graphics/inspector-tabs', 'graphics/interaction-events',
    'graphics/runtime-events', 'graphics/state-swatches', 'graphics/symbol-label',
    'graphics/motion.test', 'graphics/palette.d',
    'graphics/fbd/model', 'graphics/composition/model',
    'project-assets/data-binding',
    'views/scada/text-to-3d/industrial/dsl',
    'flow/flow-graph'
  ]],
  ['biz/scada/scada-host', [
    'host/', 'api/', 'i18n/',
    'workspace/view-store.ts', 'workspace/desktop.ts', 'workspace/asset-client.ts',
    'workspace/capabilities.ts', 'workspace/contracts.ts', 'workspace/form-submit.ts',
    'workspace/screen-content', 'workspace/scada-asset-cache.ts',
    'published-pages/api.ts',
    'project-assets/api-polling', 'project-assets/api-logic'
  ]],
  ['biz/scada/scada-widgets', [
    'plugins/',
    'graphics/symbol-components', 'graphics/symbol-vue-runtime', 'graphics/symbol-echarts-runtime',
    // 主题令牌是页面控件的最低使用方依赖：editor 也 import 这一份，反向放会成环。
    'graphics/scada-theme.css',
    'workspace/symbol-plugins.ts'
  ]],
  ['biz/scada/scada-symbols', [
    'graphics/symbol-editor/', 'graphics/symbol-source-package/', 'graphics/symbol-library/',
    'graphics/asset-history/',
    'graphics/SymbolParts.vue', 'graphics/SymbolPreview.vue', 'graphics/HtmlSymbolStage.vue',
    'views/scada/symbols/'
  ]],
  ['biz/scada/scada-fbd', ['graphics/fbd/']],
  ['biz/scada/scada-cad', ['graphics/cad-import/']],
  ['biz/scada/scada-editor', [
    'graphics/DrawingCanvas.vue', 'graphics/IndustrialLibrary.vue', 'graphics/SelectionInspector.vue',
    'graphics/DrawingToolbar.vue', 'graphics/SelectionToolbar.vue', 'graphics/CanvasDataDialog.vue',
    'graphics/CanvasNavigation.vue', 'graphics/DrawingStatusBar.vue', 'graphics/PanelRail.vue',
    'graphics/InspectorTabs.vue', 'graphics/FloatingPropertyForm.vue', 'graphics/PropertyListEditor.vue',
    'graphics/CapabilityComposer.vue', 'graphics/DecorationEditor.vue', 'graphics/MotionBar.vue',
    'graphics/RuntimeReadings.vue', 'graphics/ShapeAppearanceRules.vue', 'graphics/ShapeInputSection.vue',
    'graphics/ShapeOutput.vue', 'graphics/ShapeProperties.vue', 'graphics/StateSwatches.vue',
    'graphics/VisibilityConditionEditor.vue', 'graphics/EventBindingsEditor.vue',
    'graphics/EventBindingRow.vue', 'graphics/EventActionEditor.vue', 'graphics/DialogActionFields.vue',
    'graphics/HttpActionFields.vue', 'graphics/AssetReferenceField.vue', 'graphics/asset-choices',
    'graphics/PanelInput.vue',
    // 图元工具条与组件属性表单只服务编辑器（工业图库 / 选择检查器）：留在编辑器，
    // 图元作者包才不会反向依赖编辑器。
    'graphics/SymbolToolbar.vue', 'graphics/SourceComponentPropsEditor.vue',
    'graphics/messages.ts', 'graphics/workbench.css',
    'graphics/event-bindings.css', 'graphics/motion-bar.css', 'graphics/selection-bar.css',
    'graphics/symbol-toolbar.css', 'graphics/README.md',
    'graphics/useCanvasTheme.ts', 'graphics/useDrawingInteractionEvents.ts',
    'graphics/useDrawingRuntimeEvents.ts', 'graphics/useDrawingWorkspace.ts', 'graphics/useSelectionBar.ts',
    'graphics/composition/CompositionSaveDialog.vue', 'graphics/composition/messages',
    'graphics/composition/render-scene', 'graphics/composition/README'
  ]],
  ['biz/scada/scada-agent', ['graphics/agent/']],
  ['biz/scada/scada-3d', ['views/scada/text-to-3d/', 'graphics/three-bridge/']],
  ['biz/scada/scada-flow', ['flow/FlowEditor.vue', 'flow/FlowCanvas.vue']],
  ['biz/scada/scada-runtime', [
    'project-assets/',
    'capabilities/asset-filter/', 'capabilities/security-scope/', 'capabilities/trend/',
    'components/Echart.vue',
    'published-pages/PublishedPage.vue', 'published-pages/component-events',
    'views/scada/home/', 'views/scada/profile/', 'views/scada/published/'
  ]]
]

const PACKAGE_DIRS = new Set(SCADA_PACKAGES.map((entry) => entry.dir))

/** 老路径（相对 `scada-ui/src`）属于哪个包目录；未命中留在装配壳 `biz/scada-ui`。 */
export function scadaPackageOf(rel) {
  for (const [dir, patterns] of SCADA_PACKAGE_RULES) {
    for (const pattern of patterns) {
      if (pattern.endsWith('/')) {
        if (rel.startsWith(pattern)) return dir
        continue
      }
      if (rel === pattern) return dir
      const rest = rel.slice(pattern.length)
      // 精确文件前缀必须落在边界上：`graphics/runtime.mjs` 不能吃掉 `graphics/runtime-state.mjs`。
      if (rel.startsWith(pattern) && /^(\.[a-z]|\.d\.|[-/])/.test(rest)) return dir
      if (rel.startsWith(`${pattern}.`)) return dir
    }
  }
  return 'biz/scada/scada-ui'
}

export function isScadaPackageDir(dir) {
  return PACKAGE_DIRS.has(dir)
}

export function scadaPackageByDir(dir) {
  return SCADA_PACKAGES.find((entry) => entry.dir === dir)
}

/** 源码别名（长别名排在 `@scada/` 之前，前缀相同短的会吃掉长的）。 */
export const SCADA_ALIASES = SCADA_PACKAGES.map((entry) => [entry.alias, `studio/packages/${entry.dir}/frontend/`])

/** 别名前缀 → 包名，供「用了别人的能力就要声明依赖」使用。 */
export const SCADA_PROVIDERS = SCADA_PACKAGES.map((entry) => [entry.alias, entry.name])
