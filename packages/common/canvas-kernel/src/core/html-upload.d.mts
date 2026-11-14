export type HtmlUploadEntry = { name: string; value: string } | { name: string; blob: Blob; fileName: string; lastModified?: number }
export function validateUploadEntries(entries: unknown): HtmlUploadEntry[]
export function restoreUploadForm(entries: unknown): FormData
