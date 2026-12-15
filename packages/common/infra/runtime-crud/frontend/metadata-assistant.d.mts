import type { EditorDocument } from './metadata-editor.mjs'
import type { Metadata } from './controller.mjs'

export const PERMISSION_KEYS: readonly string[]
export const metadataParameters: Record<string, unknown>
export const metadataPrompt: string
export function metadataContext(doc: EditorDocument | Metadata): Record<string, unknown>
export function prepareMetadataDraft(text: string, args: unknown, creating?: boolean): {
  doc: EditorDocument
  permissions: Record<string, boolean>
  fields: number
}
