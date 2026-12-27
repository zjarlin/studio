export function resolveApiAssetUrl(apiBase, value) {
  const asset = value.trim()
  if (!asset || /^(https?:\/\/|data:image\/|blob:)/i.test(asset)) {
    return asset
  }
  return `${apiBase.replace(/\/+$/, '')}/${asset.replace(/^\/+/, '')}`
}

/**
 * 个人资料可能缺失：后端在「资料与所访问租户不匹配」等场景会回 `data=null`（HTTP 200）。
 * 调用方一律走这里，避免直接读 `profile.avatar` 把整页打成 TypeError。
 */
export function withResolvedAvatar(apiBase, profile) {
  if (!profile || !profile.avatar) {
    return profile ?? null
  }
  return { ...profile, avatar: resolveApiAssetUrl(apiBase, profile.avatar) }
}

export function buildAvatarUploadForm(file) {
  const data = new FormData()
  data.append('file', file, file.name || 'avatar.png')
  data.append('directory', 'avatar')
  return data
}
