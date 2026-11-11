// 业务项目上下文包：租户**内部**的项目维度（`iot_project`）在前端的唯一实现。
//
// 宿主只做装配：启动时 `loadProjects()` 一次、路由守卫用 `ensureProjectContext()`、
// 顶栏挂 `ProjectSelect`、需要门禁的页面用 `ProjectContext` 包一层。
export {
  acceptProjectRoute,
  ensureProjectContext,
  loadProjects,
  preferredProject,
  projectContext,
  projectForRoute,
  requiresProject,
  resetProjectContext,
  selectProject,
  setActiveProject,
  PROJECT_MANAGEMENT_ROUTE,
  type BusinessProject
} from './context'
export { projectMessages } from './messages'
export { default as ProjectSelect } from './ProjectSelect.vue'
export { default as ProjectContext } from './ProjectContext.vue'
