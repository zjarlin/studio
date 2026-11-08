# 通用规则编辑

`RuleEngineForm` 负责草稿读取、保存、校验与模拟；条件、动作和模拟结果分别由独立组件展示。
`RulePredicateEditor` 直接编辑比较与嵌套 AND/OR/NOT 表达式；不会把嵌套树压平成临时表单副本。
`rule-defaults.mjs` 只创建无行业预设的设备规则，事实字段由用户从目录选择。

此页面是规则 DSL 的表单编辑器，不是 SCADA 流程画布，也尚未实现对象集合量词或通用状态机。
集合聚合只对目录标为可聚合的来源开放；周期对比当前仅支持命中比例的变化，不展示尚未执行的数值聚合选项。

验证：宿主 `ui` 下运行 `node --test scripts/rule-engine-form.test.mjs` 与前端构建。
Mac mini 仅编辑及轻量检查，构建交由 182 流水线。
