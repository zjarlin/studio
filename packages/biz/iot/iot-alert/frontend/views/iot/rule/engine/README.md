# 通用规则编辑

`RuleEngineForm` 负责草稿读取、保存、校验与模拟；条件、动作和模拟结果分别由独立组件展示。
`RulePredicateEditor` 直接编辑比较与嵌套 AND/OR/NOT 表达式；不会把嵌套树压平成临时表单副本。
`RuleActionsEditor` 的执行动作固定为两种、可多选：**WebSocket 弹窗通知**（`SHOW_POPUP`，
不写库）与**入告警库**（`CREATE_ALARM`）。历史 DSL 里的其它动作只读回显、可逐条删除，
保存时原样保留，避免打开旧规则就把现场配置抹掉。

两种动作的文案都支持两种来源（`params.messageMode`）：

- `TEMPLATE`（默认）：`${rootObjectName}` / `${device.telemetry.temperature}` 这类变量插值；
- `SCRIPT`：在 Monaco 里写 TypeScript，模块 `export default (datas) => string` 或
  `export function render(datas)`。`datas` 同时提供 `rootObjectName` / `ruleName` / `facts` /
  `value` / `matchedCount` / `totalCount` / `matchRatio`，并把 facts 展开到顶层。
  Monaco 通过 `monaco-setup.ts` 动态加载并按需下载，不进入规则页首屏；类型声明只有
  `RuleMessageDatas` 一份，服务端 `rule-message.ts` 与编辑器保持同形。

脚本在规则引擎进程内执行（与运行时驱动同一信任模型，不是沙箱），保存时只做
`Bun.Transpiler` 语法/导出校验；运行期抛错或返回空串会回退到 `messageTemplate`，
原因写进动作回执的 `message`。若后续要接非受信作者，必须换成 Worker / isolate。
`rule-defaults.mjs` 只创建无行业预设的设备规则，事实字段由用户从目录选择。

样式自 2026-12-13 批 5 起不再集中在外置 `rule-form.css`：表单间距 / 响应式列数 /
卡片边界 / 变量选择器的字号与滚动都在各组件模板的原子类里；`max-width:1100` 与
`max-width:760` 分别由 `max-bp-1101` / `bp-761` 表达。弹窗与告警的多行勾选卡片住在
`frontend/components/rule-engine/RuleActionChoice.vue`，它没有 `<style>`，ElCheckbox
的整行高度、内边距与勾选框首行对齐由原子类与转义变体
`[&_.el-checkbox\_\_input]:mt-[2px]` 表达。

此页面是规则 DSL 的表单编辑器，不是 SCADA 流程画布，也尚未实现对象集合量词或通用状态机。
集合聚合只对目录标为可聚合的来源开放；周期对比当前仅支持命中比例的变化，不展示尚未执行的数值聚合选项。

验证：本页没有独立的纯函数测试文件；唯一的纯函数是 `rule-defaults.mjs`，用宿主 `ui` 下的
`node -e` 断言（见 `studio/packages/biz/iot/iot-alert/README.md`）。样式与挂载契约由
`ui/test/rule-engine-styles-guard.test.mjs` 的 8 条结构门禁守（无 `<style src>`、
响应式列数、包装件转义变体）。界面验收在 182 流水线部署后做。

`MessageScriptEditor.vue` 是规则抽屉内的 Monaco 子组件，依赖登录态、规则目录和
宿主 WebSocket/后端才能完整验收；本轮没有生成独立截图，视觉验收随 182 运行态一起做。
