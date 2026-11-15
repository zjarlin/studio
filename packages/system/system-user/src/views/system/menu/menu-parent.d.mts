export const ROOT_PARENT_ID: 0
export function resolveParentId(parentId?: number | null): number
export function isExternalPath(path?: string | null): boolean
export function menuPathError(input: {
  type?: number | null
  path?: string | null
  parentId?: number | null
}): string | null
