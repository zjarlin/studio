export function sanitizeModelKey(value: unknown): string
export function modelFileName(key: unknown, version?: number | null): string
export function modelKeyFromFileName(fileName: unknown): string
export function downloadJsonFile(fileName: string, content: string): void
export function isValidModelKey(value: unknown): boolean
