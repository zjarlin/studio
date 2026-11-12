export const DEFAULT_RUNTIME_CONFIGURATION: Readonly<Record<string, unknown>>
export function normalizeRuntimeConfiguration(
  value: unknown,
  defaults: Record<string, unknown>,
  normalizers?: Record<string, (value: unknown, fallback: unknown) => unknown>
): Record<string, unknown>
export function normalizeDevToolsConfiguration(
  value: unknown,
  fallback: unknown
): Record<string, unknown>
export function normalizeThemeColor(value: unknown, fallback: string): string
