/** 工作台 URL 与宿主能力共享的类型契约。 */
export type EditorMode = 'edit' | 'run'

export type WorkspaceTool =
  | 'views'
  | 'drawing'
  | 'workshop'
  | 'variables'
  | 'functions'
  | 'devices'
  | 'flows'
  | 'run-link'

/** 工作台内的两个页签；图元工坊与接口库不再各占一个侧栏入口。 */
export type WorkshopTab = 'symbols' | 'apis'
