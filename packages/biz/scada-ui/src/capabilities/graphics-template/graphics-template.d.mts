// 图形模板（对象复用，白皮书 §5.7.9）的公开契约。

export interface TemplateSlot {
  name: string
  label?: string
}

export interface TemplateElement {
  key: string
  shape?: string
  text?: string
  fill?: string
  stroke?: string
}

export interface GraphicsTemplate {
  id: string
  name: string
  version?: number
  slots: TemplateSlot[]
  elements: TemplateElement[]
}

export interface GraphicsInstance {
  id: string
  templateId: string
  name: string
  templateVersion: number
  bindings: Record<string, string | number | null>
  overrides: {
    name?: string
    elements?: Record<string, Partial<TemplateElement>>
  }
}

export interface ResolvedElement extends TemplateElement {
  key: string
}

export interface ResolvedInstance {
  id: string
  templateId: string
  name: string
  templateVersion: number
  /** 实例版本落后于模板版本时为 true，界面据此提示已刷新。 */
  stale: boolean
  elements: ResolvedElement[]
}

export function defineTemplate(input: Partial<GraphicsTemplate> & { id: string; slots?: (string | TemplateSlot)[] }): GraphicsTemplate
export function instantiate(template: GraphicsTemplate, bindings?: Record<string, string | number | null>, options?: { id?: string; name?: string }): GraphicsInstance
export function renderElements(template: GraphicsTemplate, instance: GraphicsInstance): ResolvedElement[]
export function resolve(template: GraphicsTemplate, instance: GraphicsInstance): ResolvedInstance
export function resolveAll(templates: GraphicsTemplate[], instances: GraphicsInstance[]): ResolvedInstance[]
export function bumpTemplate(template: GraphicsTemplate, patch?: Partial<GraphicsTemplate>): GraphicsTemplate
export function overrideInstance(instance: GraphicsInstance, patch?: { name?: string; elements?: Record<string, Partial<TemplateElement>> }): GraphicsInstance
