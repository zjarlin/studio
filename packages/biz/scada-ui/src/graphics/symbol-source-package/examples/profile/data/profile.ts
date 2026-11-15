export interface ProfileRole {
  id?: number | string
  name: string
  code?: string
}

export interface ProfileDepartment {
  id?: number | string
  name: string
}

export interface ProfileData {
  id?: number | string
  username: string
  nickname: string
  email: string
  mobile: string
  sex: number
  avatar: string
  createTime?: string | number
  loginDate?: string | number
  loginIp?: string
  dept?: ProfileDepartment | null
  roles?: ProfileRole[]
  posts?: { id?: number | string; name: string }[]
}

export interface PermissionInfo {
  roles: string[]
  permissions: string[]
  menus: unknown[]
}

export interface ProfileDraft {
  nickname: string
  email: string
  mobile: string
  sex: number
  avatarFile: File | null
  avatarRemoved: boolean
}

export function normalizeProfile(value: unknown): ProfileData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  if (!source.username && !source.nickname) return null
  return {
    id: typeof source.id === 'number' || typeof source.id === 'string' ? source.id : undefined,
    username: text(source.username),
    nickname: text(source.nickname),
    email: text(source.email),
    mobile: text(source.mobile),
    sex: finiteNumber(source.sex),
    avatar: text(source.avatar),
    createTime: timeValue(source.createTime),
    loginDate: timeValue(source.loginDate),
    loginIp: text(source.loginIp),
    dept: readDepartment(source.dept),
    roles: readNamedItems(source.roles) as ProfileRole[],
    posts: readNamedItems(source.posts)
  }
}

export function normalizePermissionInfo(value: unknown): PermissionInfo {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
  return {
    roles: stringArray(source.roles),
    permissions: stringArray(source.permissions),
    menus: Array.isArray(source.menus) ? source.menus : []
  }
}

export function displayName(profile: ProfileData): string {
  return profile.nickname.trim() || profile.username.trim() || '未命名用户'
}

export function initials(profile: ProfileData): string {
  return displayName(profile).slice(0, 1).toUpperCase()
}

export function formatDate(value?: string | number): string {
  if (value === undefined || value === null || value === '') return '未记录'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
}

export function resolveAvatar(value: string): string {
  if (!value) return ''
  if (/^(?:data:|blob:|https?:)/i.test(value)) return value
  const buildConfig = (globalThis as unknown as { scada?: { buildConfig?: Record<string, unknown> } }).scada?.buildConfig
  const base = typeof buildConfig?.VITE_API_BASE === 'string' ? buildConfig.VITE_API_BASE : ''
  if (!value.startsWith('/')) return value
  return `${base.replace(/\/$/, '')}${value}`
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
}

function finiteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function timeValue(value: unknown): string | number | undefined {
  return typeof value === 'string' || typeof value === 'number' ? value : undefined
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => {
        if (typeof item === 'string') return item
        if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
          return (item as { name: string }).name
        }
        return ''
      }).filter(Boolean)
    : []
}

function readDepartment(value: unknown): ProfileDepartment | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  const name = text(source.name).trim()
  return name ? { id: source.id as number | string | undefined, name } : null
}

function readNamedItems(value: unknown): { id?: number | string; name: string; code?: string }[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const source = item as Record<string, unknown>
    const name = text(source.name).trim()
    return name ? [{ id: source.id as number | string | undefined, name, code: text(source.code) || undefined }] : []
  })
}
