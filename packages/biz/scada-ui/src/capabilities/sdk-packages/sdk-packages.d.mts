// 客户端二次开发（白皮书 §5.7.13）的公开契约。

export const SDK_PACKAGES: { code: string; label: string; desc: string }[]
export const COMPONENT_KINDS: { DATABASE: string; UI: string }
export const COMPONENT_CAPABILITIES: string[]

export interface ComponentDefinition {
  code: string
  kind: string
  label?: string
  capabilities?: string[]
  properties?: Record<string, string | { type?: string }>
  methods?: Record<string, string | { returns?: string; params?: unknown[] }>
  draw?: (...args: unknown[]) => unknown
  onEvent?: (...args: unknown[]) => unknown
}

export interface RegisteredComponent {
  code: string
  kind: string
  label: string
  capabilities: string[]
  properties: Record<string, { type?: string }>
  methods: Record<string, { returns?: string; params?: unknown[] }>
}

export function defineComponent(input: ComponentDefinition): RegisteredComponent

export interface ComponentRegistry {
  register(component: ComponentDefinition): string
  get(code: string): (RegisteredComponent & { draw?: unknown; onEvent?: unknown }) | null
  byKind(kind: string): RegisteredComponent[]
  list(): RegisteredComponent[]
  scriptMembers(code: string): {
    properties: { name: string; type: string }[]
    methods: { name: string; returns: string; params: unknown[] }[]
  }
}

export function createComponentRegistry(): ComponentRegistry

export interface GalleryItem {
  code: string
  name: string
  primitives: Record<string, unknown>[]
  palette?: unknown
  bindings: string[]
}

export function defineGallery(input: { code: string; name: string; primitives: Record<string, unknown>[]; palette?: unknown; bindings?: string[] }): GalleryItem

export interface GalleryRegistry {
  define(item: { code: string; name: string; primitives: Record<string, unknown>[]; palette?: unknown; bindings?: string[] }): string
  get(code: string): GalleryItem | null
  list(): { code: string; name: string; primitives: number; bindings: string[] }[]
  count(): number
}

export function createGalleryRegistry(builtin?: GalleryItem[]): GalleryRegistry

export interface DriverPackage {
  code: string
  language: string
  protocol: string
  frameworkResponsibilities: string[]
  parse: (frame: unknown, context: unknown) => unknown
}

export function defineDriverPackage(input: { code: string; language?: string; protocol: string; parse: (frame: unknown, context: unknown) => unknown }): DriverPackage
export function runDriverParse(driverPackage: DriverPackage, frame: unknown, context?: unknown): unknown
export function packageCatalog(): { code: string; label: string; desc: string }[]
