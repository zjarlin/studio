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

/** 工作台内的页签：图元工坊、接口库与模型素材各自一个，不各占一个侧栏工具。 */
export type WorkshopTab = 'symbols' | 'apis' | 'models'
