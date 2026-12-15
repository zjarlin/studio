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

export type WorkshopTab = 'symbols' | 'apis'
