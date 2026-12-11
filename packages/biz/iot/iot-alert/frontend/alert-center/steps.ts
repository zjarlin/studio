/**
 * 告警中心流程的步骤表：`[页面 component（= 后端菜单 component）, 步骤文案]`，数组顺序即导航顺序。
 *
 * 单独成文件而不是写在 `index.ts` 里：`AlertWorkflow.vue` 也要读这张表，
 * 而 `index.ts` 会 import `AlertWorkflow.vue` —— 常量与组件放在同一个 barrel 里
 * 会形成循环依赖。表是纯数据，谁都可以 import。
 *
 * `component` 与页面文件位置推导出的键逐字一致（`frontend/views/iot/rule/engine/index.vue`
 * → `iot/rule/engine/index`），所以这一步不引入第二套路由表：菜单行不存在时该步自动消失。
 */
export const ALERT_CENTER_STEPS = [
  ['iot/rule/engine/index', '设置告警规则'],
  ['iot/alert/notify-group/index', '选择接收人'],
  ['iot/alert/notify-policy/index', '设置通知策略'],
  ['iot/alert/record/index', '查看告警记录']
] as const

/** 第 2、3 步标「可选」：告警规则可以只落记录，不配接收人与通知策略。 */
export const ALERT_CENTER_OPTIONAL_STEPS: readonly number[] = [1, 2]

/** 流程壳标题；四个步骤页共用。 */
export const ALERT_CENTER_TITLE = '告警中心'
