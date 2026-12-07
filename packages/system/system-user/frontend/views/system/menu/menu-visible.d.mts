export function menuVisibleOf(row: { visible?: unknown } | null | undefined): boolean
export function menuVisiblePatch(
  id: number | string,
  visible: unknown
): { id: number | string; visible: boolean }
