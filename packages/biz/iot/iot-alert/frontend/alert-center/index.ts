/**
 * 告警中心流程壳：四个页面共享一条步骤条与上/下一步。
 *
 * 为什么住在本包里而不是宿主 `ui/src`：步骤表是「哪几个页面属于同一条流程」的业务事实，
 * 横跨规则引擎与告警页；两个包合并后由本包唯一持有，宿主只按页面 `component`
 * 把它挂到路由上。
 *
 * 为什么放在 `frontend/alert-center/` 而不是 `frontend/views/`：`pages.ts` 的
 * `import.meta.glob('./frontend/views/**')` 会把每个 `.vue` 都注册成可分配菜单的页面。
 * 流程壳没有页面身份（没有 `v-meta`、没有后端菜单 `component`），不能进 `views/`。
 */
import AlertWorkflow from './AlertWorkflow.vue'

/**
 * 步骤表：`[页面 component（= 后端菜单 component）, 步骤文案]`，数组顺序即导航顺序。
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

/** 流程壳标题；宿主不写第二份。 */
export const ALERT_CENTER_TITLE = '告警中心'

export interface AlertCenterStep {
  path: string
  label: string
  optional: boolean
}

export { AlertWorkflow }
