// SCADA 组态功能包的清单（唯一事实来源）：包目录 / 包名 / 源码别名。
//
// 为什么要在门禁里放这张表：`scada-ui` 曾经一个包同时装着场景模型、画布编辑器、图元作者、
// 图元插件、FBD、CAD、三维、流程画布与运行器，`graphics/` 里 177 个文件互相穿引用，
// 「按目录拆」只会把循环拆到包外。这份清单是包级边界门禁（`boundaries.mjs`）的输入，
// 不要再维护第二份；历史「老路径 → 新包」映射表在迁移完成后已删除。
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
