// 同一校验函数同时在父层调用、序列化到sandbox执行；不得捕获模块外常量。
export function validateUploadEntries(entries) {
  if (!Array.isArray(entries) || entries.length > 100) throw new Error('上传字段最多100项')
  let files = 0, bytes = 0, textBytes = 0
  const encoder = new TextEncoder()
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('上传字段格式无效')
    if (typeof entry.name !== 'string' || !entry.name.length || entry.name.length > 128 || /[\x00-\x1f\x7f]/.test(entry.name)) throw new Error('上传字段名无效')
    textBytes += encoder.encode(entry.name).length
    if (typeof entry.value === 'string') {
      if (Object.keys(entry).some(key => !['name', 'value'].includes(key))) throw new Error('上传字符串字段包含额外配置')
      textBytes += encoder.encode(entry.value).length
    } else {
      if (Object.keys(entry).some(key => !['name', 'blob', 'fileName', 'lastModified'].includes(key))) throw new Error('上传文件字段包含额外配置')
      if (!(entry.blob instanceof Blob)) throw new Error('上传文件必须是Blob')
      if (typeof entry.fileName !== 'string' || !entry.fileName.length || entry.fileName.length > 255 || /[\x00-\x1f\x7f]/.test(entry.fileName)) throw new Error('上传文件名无效')
      if (entry.lastModified !== undefined && (!Number.isSafeInteger(entry.lastModified) || entry.lastModified < 0)) throw new Error('上传文件时间无效')
      if (++files > 20 || entry.blob.size > 16 * 1024 * 1024) throw new Error('上传最多20文件且单文件不能超过16 MiB')
      bytes += entry.blob.size
      textBytes += encoder.encode(entry.fileName).length + encoder.encode(entry.blob.type).length
    }
    if (bytes > 32 * 1024 * 1024) throw new Error('上传文件总量不能超过32 MiB')
    if (textBytes > 65536) throw new Error('上传字符串UTF-8总量不能超过64 KiB')
  }
  return entries
}

export function restoreUploadForm(entries) {
  validateUploadEntries(entries)
  const form = new FormData()
  for (const entry of entries) {
    if (typeof entry.value === 'string') form.append(entry.name, entry.value)
    else form.append(entry.name, new File([entry.blob], entry.fileName, { type: entry.blob.type, lastModified: entry.lastModified ?? 0 }), entry.fileName)
  }
  return form
}
