/**
 * 告警中心流程壳：四个步骤页共享一条步骤条与上/下一步。
 *
 * 为什么住在本包里而不是宿主 `ui/src`：步骤表是「哪几个页面属于同一条流程」的业务事实，
 * 横跨规则引擎与告警页；两个包合并后由本包唯一持有。
 *
 * 为什么放在 `frontend/alert-center/` 而不是 `frontend/views/`：`pages.ts` 的
 * `import.meta.glob('./frontend/views/**')` 会把每个 `.vue` 都注册成可分配菜单的页面。
 * 流程壳没有页面身份（没有 `v-meta`、没有后端菜单 `component`），不能进 `views/`。
 *
 * 每个步骤页在自己的模板根部写 `<AlertWorkflow v-meta="…">`，把页面内容放进默认插槽：
 * 页面身份仍然由各自的 `v-meta` 自注册，宿主 router 不再认识这条流程。
 */
import AlertWorkflow from './AlertWorkflow.vue'

export { ALERT_CENTER_OPTIONAL_STEPS, ALERT_CENTER_STEPS, ALERT_CENTER_TITLE } from './steps'

export { AlertWorkflow }
