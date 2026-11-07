// 丰富的图形对象（白皮书 §5.7.1）的公开契约。

export const PRIMITIVES: { code: string; label: string; geometry: string[] }[]
export const CONTROLS: { code: string; label: string; group: string }[]
export const GALLERY_CATEGORIES: string[]

export function listPrimitives(): { code: string; label: string; geometry: string[] }[]
export function describePrimitive(code: string): { code: string; label: string; geometry: string[] } | null
export function listControls(group?: string): { code: string; label: string; group: string }[]
export function describeControl(code: string): { code: string; label: string; group: string } | null

export interface GalleryItemInput {
  code: string
  name?: string
  category: string
  primitives?: { primitive: string; geometry?: Record<string, unknown> }[]
  animations?: { kind: string; trigger?: string | null }[]
  bindings?: string[]
  logic?: unknown
}

export interface GalleryItem {
  code: string
  name: string
  category: string
  primitives: { primitive: string; geometry: Record<string, unknown> }[]
  animations: { kind: string; trigger: string | null }[]
  bindings: string[]
  logic: unknown
}

export function defineGalleryItem(input: GalleryItemInput): GalleryItem

export interface Gallery {
  define(item: GalleryItemInput): string
  get(code: string): GalleryItem | null
  byCategory(category: string): { code: string; name: string; category: string; primitives: number; animations: string[]; bindings: string[] }[]
  list(): { code: string; name: string; category: string; primitives: number; animations: string[]; bindings: string[] }[]
  summary(): { total: number; categories: number; byCategory: Record<string, number> }
  instantiate(code: string, bindings: Record<string, unknown>): { code: string; category: string; bindings: Record<string, unknown>; animations: { kind: string; trigger: string | null }[] }
}

export function createGallery(builtin?: GalleryItemInput[]): Gallery
export function catalogSummary(): { primitives: number; controls: number; baseControls: number; dataControls: number; galleryCategories: number }
