// 同一校验函数供宿主与沙箱使用；序列化时不得依赖模块外变量。
export function validateExportFile(blob, fileName, mimeType) {
  if (!(blob instanceof Blob) || blob.size > 16 * 1024 * 1024) throw new Error('导出必须是Blob且不能超过16 MiB')
  if (typeof fileName !== 'string' || !fileName.length || fileName.length > 180 || new TextEncoder().encode(fileName).length > 240 || fileName.trim() !== fileName ||
      ['.', '..'].includes(fileName) || /[\x00-\x1f\x7f/\\<>:"|?*]/.test(fileName)) throw new Error('导出文件名无效，不能包含路径、URL或控制字符')
  if (mimeType !== undefined && (typeof mimeType !== 'string' || mimeType.length > 127 || !/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/.test(mimeType))) throw new Error('导出MIME类型无效')
  return { blob, fileName, mimeType }
}
