export function resolveApiAssetUrl(apiBase: string, value: string): string
export function withResolvedAvatar<T extends { avatar?: string }>(
  apiBase: string,
  profile: T | null | undefined
): T | null
export function buildAvatarUploadForm(file: File): FormData
