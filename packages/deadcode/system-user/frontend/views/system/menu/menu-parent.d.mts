export const ROOT_PARENT_ID: '0'
export function resolveParentId(parentId?: number | string | null): string
export function isRootParentId(parentId?: number | string | null): boolean
export function isExternalPath(path?: string | null): boolean
export function menuPathError(input: {
  type?: number | null
  path?: string | null
  parentId?: number | string | null
}): string | null
export function parentTreeOf<T extends object>(
  candidates: T[]
): readonly [{ id: '0'; name: '主类目'; children: T[] }]
