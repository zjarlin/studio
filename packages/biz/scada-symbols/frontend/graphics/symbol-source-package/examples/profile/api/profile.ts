import {
  normalizePermissionInfo,
  normalizeProfile,
  type PermissionInfo,
  type ProfileData,
  type ProfileDraft
} from '../data/profile'

export const PROFILE_READ_API = 'page_api_7d99c3fec2169696c7e3'
export const PROFILE_PERMISSION_API = 'page_api_0a36a5119818202dee10'
export const PROFILE_AVATAR_UPLOAD_API = 'page_api_07bf0a60bd2125c436e2'
export const PROFILE_UPDATE_API = 'page_api_3153e05ddfb1a9caeb3d'
export const PROFILE_PASSWORD_API = 'page_api_27a2a0246513954b8ac6'

interface ScadaBridge {
  invokeApi<T = unknown>(code: string, variables?: Record<string, unknown>): Promise<T>
  uploadApi<T = unknown>(code: string, form: FormData, variables?: Record<string, unknown>): Promise<T>
}

function bridge(): ScadaBridge {
  const value = (globalThis as unknown as { scada?: Partial<ScadaBridge> }).scada
  if (!value || typeof value.invokeApi !== 'function' || typeof value.uploadApi !== 'function') {
    throw new Error('图元宿主接口不可用')
  }
  return value as ScadaBridge
}

export async function readProfileBundle(): Promise<{
  profile: ProfileData | null
  permissions: PermissionInfo
}> {
  const [profileResponse, permissionResponse] = await Promise.all([
    bridge().invokeApi(PROFILE_READ_API),
    bridge().invokeApi(PROFILE_PERMISSION_API)
  ])
  return {
    profile: normalizeProfile(profileResponse),
    permissions: normalizePermissionInfo(permissionResponse)
  }
}

export async function uploadAvatar(file: File): Promise<string> {
  const form = new FormData()
  form.append('file', file, file.name || 'avatar.png')
  form.append('directory', 'avatar')
  const response = await bridge().uploadApi(PROFILE_AVATAR_UPLOAD_API, form)
  const path = uploadedPath(response)
  if (!path) throw new Error('头像上传没有返回文件地址')
  return path
}

export async function saveProfile(draft: ProfileDraft, avatar: string): Promise<void> {
  await bridge().invokeApi(PROFILE_UPDATE_API, {
    data: {
      nickname: draft.nickname.trim(),
      email: draft.email.trim(),
      mobile: draft.mobile.trim(),
      sex: draft.sex,
      avatar
    }
  })
}

export async function savePassword(oldPassword: string, newPassword: string): Promise<void> {
  await bridge().invokeApi(PROFILE_PASSWORD_API, {
    data: { oldPassword, newPassword }
  })
}

export function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  if (typeof error === 'string' && error.trim()) return error.trim()
  return fallback
}

function uploadedPath(value: unknown): string {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const source = value as Record<string, unknown>
  if (typeof source.data === 'string' && source.data) return source.data
  if (typeof source.url === 'string' && source.url) return source.url
  if (source.data && typeof source.data === 'object' && !Array.isArray(source.data)) {
    return uploadedPath(source.data)
  }
  return ''
}
