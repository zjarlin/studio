/** 校验自生成文件；只接受Blob、普通UTF-8文件名及可选MIME，不接受URL或路径。 */
export function validateExportFile(blob: unknown, fileName: unknown, mimeType?: unknown): { blob: Blob; fileName: string; mimeType: string | undefined }
