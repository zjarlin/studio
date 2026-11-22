import { platformError, type LoginPrincipal } from '@zjarlin/platform-http/shared'
import type { AuthProfileUpdate, AuthRepository, AuthUser, UserProfileResponse } from '../../app/contracts.ts'
import type { RuntimeConfig } from '../../config.ts'
import { BcryptPasswordVerifier, hashPassword } from '../../auth/password.ts'
import { JwtTokenService } from '../../auth/tokens.ts'

const SUPER_ADMIN_ROLE = 'super_admin'
const LEGACY_CLIENT_WILDCARD = '*:*:*'
const LEGACY_LOGIN_WILDCARD = '*:*'

/** 登录响应字段与旧管理端逐字对齐。 */
export interface LoginResponse {
  readonly userId: number
  readonly accessToken: string
  readonly refreshToken: string
  readonly expiresTime: number
}

/** 权限信息响应字段与旧管理端逐字对齐。 */
export interface PermissionInfoResponse {
  readonly user: {
    readonly id: number
    readonly username: string
    readonly nickname: string
    readonly email?: string
    readonly avatar: string
    readonly depts: string[]
    readonly deptIds: string[]
    readonly tenantId: number
  }
  readonly roles: string[]
  readonly permissions: string[]
  readonly menus: NonNullable<AuthUser['menus']>
}

/** 宿主认证服务集中处理密码、令牌、用户刷新和权限快照。 */
export class AuthenticationServiceImpl {
  private readonly password = new BcryptPasswordVerifier()
  readonly tokens: JwtTokenService

  constructor(
    private readonly repository: AuthRepository,
    config: Pick<RuntimeConfig,
      'JWT_SECRET'
      | 'JWT_ISSUER'
      | 'JWT_AUDIENCE'
      | 'JWT_ACCESS_TOKEN_SECONDS'
      | 'JWT_REFRESH_TOKEN_SECONDS'
    >,
  ) {
    this.tokens = new JwtTokenService(config)
  }

  async login(username: unknown, password: unknown): Promise<LoginResponse> {
    const normalizedUsername = requiredText(username, '登录账号不能为空')
    const normalizedPassword = requiredText(password, '密码不能为空')
    const user = await this.repository.findByUsername(normalizedUsername)
    if (user === null || !await this.password.verify(normalizedPassword, user.password)) {
      throw platformError('validation', '登录失败，账号密码不正确')
    }
    if (user.status !== 1) {
      throw platformError('validation', '登录失败，账号被禁用')
    }
    return this.issue(user)
  }

  async refresh(refreshToken: unknown): Promise<LoginResponse> {
    const token = requiredText(refreshToken, '刷新令牌不能为空')
    const claims = await this.tokens.verifyRefresh(token)
    const user = await this.repository.findById(claims.principal.userId)
    if (user === null) {
      throw platformError('authentication', '刷新令牌无效')
    }
    if (user.status !== 1) {
      throw platformError('authentication', '登录失败，账号被禁用')
    }
    return this.issue(user)
  }

  async revoke(accessToken: string | null): Promise<boolean> {
    if (accessToken !== null && accessToken.length > 0) {
      await this.tokens.revokeAccessToken(accessToken)
    }
    return true
  }

  async profile(userId: number): Promise<UserProfileResponse> {
    const user = await this.repository.findById(userId)
    if (user === null) {
      throw platformError('notFound', '用户不存在')
    }
    const dept = user.deptIds?.[0] === undefined
      ? null
      : {
          id: user.deptIds[0],
          name: user.depts?.[0] ?? '',
        }
    return {
      id: user.userId,
      username: user.username,
      tenantId: user.tenantId,
      nickname: user.nickname ?? '',
      email: user.email ?? '',
      mobile: user.mobile ?? '',
      sex: user.sex ?? 0,
      avatar: user.avatar ?? '',
      createTime: user.createTime ?? null,
      dept,
      roles: (user.profileRoles ?? []).map((role) => ({ ...role })),
      posts: (user.posts ?? []).map((post) => ({ ...post })),
    }
  }

  async updateProfile(userId: number, input: unknown): Promise<boolean> {
    const changes = profileChangesOf(input)
    const updated = await this.repository.updateProfile(userId, changes)
    if (!updated) {
      throw platformError('notFound', '用户不存在')
    }
    return true
  }

  async updatePassword(
    userId: number,
    oldPasswordInput: unknown,
    newPasswordInput: unknown,
    accessToken: string | null,
  ): Promise<boolean> {
    const oldPassword = passwordOf(oldPasswordInput, '旧密码不能为空')
    const newPassword = passwordOf(newPasswordInput, '新密码不能为空')
    if (oldPassword === newPassword) {
      throw platformError('validation', '新密码不能与当前密码相同')
    }
    const user = await this.repository.findById(userId)
    if (user === null) {
      throw platformError('notFound', '用户不存在')
    }
    if (!await this.password.verify(oldPassword, user.password)) {
      throw platformError('validation', '用户密码校验失败')
    }
    const updated = await this.repository.updatePassword(userId, await hashPassword(newPassword))
    if (!updated) {
      throw platformError('notFound', '用户不存在')
    }
    if (accessToken === null || accessToken.length === 0) {
      throw platformError('authentication', '未登录')
    }
    await this.tokens.revokeAccessToken(accessToken)
    return true
  }

  async permissionInfo(userId: number): Promise<PermissionInfoResponse> {
    const user = await this.repository.findById(userId)
    if (user === null) {
      throw platformError('authentication', '未登录')
    }
    return {
      user: {
        id: user.userId,
        username: user.username,
        nickname: user.nickname ?? '',
        ...(user.email === undefined ? {} : { email: user.email }),
        avatar: user.avatar ?? '',
        depts: [...(user.depts ?? [])],
        deptIds: [...(user.deptIds ?? [])],
        tenantId: user.tenantId,
      },
      roles: [...user.roles],
      permissions: snapshotPermissions(user),
      menus: [...(user.menus ?? [])],
    }
  }

  principalOf(user: AuthUser): LoginPrincipal {
    return {
      userId: user.userId,
      userType: user.userType,
      tenantId: user.tenantId,
      permissions: user.tokenPermissions ?? loginPermissions(user),
      roles: user.roles,
    }
  }

  private async issue(user: AuthUser): Promise<LoginResponse> {
    const tokenPair = await this.tokens.issue(this.principalOf(user))
    return {
      userId: user.userId,
      accessToken: tokenPair.accessToken,
      refreshToken: tokenPair.refreshToken,
      expiresTime: tokenPair.expiresTime,
    }
  }
}

/** 权限快照保留菜单权限，并为超级管理员补上旧客户端通配码。 */
function snapshotPermissions(user: AuthUser): string[] {
  const permissions = new Set([...user.permissions, ...(user.clientPermissions ?? [])])
  if (user.roles.includes(SUPER_ADMIN_ROLE)) {
    permissions.add(LEGACY_CLIENT_WILDCARD)
  }
  return [...permissions]
}

/** 签发令牌仍沿用旧登录码，同时保留非超级管理员的菜单权限快照。 */
function loginPermissions(user: AuthUser): readonly string[] {
  if (user.roles.includes(SUPER_ADMIN_ROLE)) {
    return [LEGACY_LOGIN_WILDCARD]
  }
  return user.permissions
}

function profileChangesOf(value: unknown): AuthProfileUpdate {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', '请求必须是 JSON 对象')
  }
  const body = value as Record<string, unknown>
  const nickname = profileText(body.nickname, '', '用户昵称不能为空')
  if (nickname.length === 0) {
    throw platformError('validation', '用户昵称不能为空')
  }
  if (nickname.length > 30) {
    throw platformError('validation', '用户昵称长度不能超过 30 个字符')
  }
  const email = profileText(body.email, '', '邮箱长度不能超过 50 个字符')
  if (email.length > 50) {
    throw platformError('validation', '邮箱长度不能超过 50 个字符')
  }
  if (email.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw platformError('validation', '邮箱格式不正确')
  }
  const mobile = profileText(body.mobile, '', '手机号长度必须 11 位')
  if (mobile.length > 0 && !/^\d{11}$/.test(mobile)) {
    throw platformError('validation', '手机号长度必须 11 位')
  }
  const avatar = profileText(body.avatar, '', '头像地址格式不正确')
  if (avatar.length > 0 && !isAvatarReference(avatar)) {
    throw platformError('validation', '头像地址格式不正确')
  }
  const sex = body.sex === undefined || body.sex === null || body.sex === '' ? 0 : Number(body.sex)
  if (!Number.isInteger(sex) || (sex !== 0 && sex !== 1 && sex !== 2)) {
    throw platformError('validation', '性别只能是未设置、男或女')
  }
  return { nickname, email, mobile, sex, avatar }
}

function profileText(value: unknown, fallback: string, message: string): string {
  if (value === undefined || value === null) {
    return fallback
  }
  if (typeof value !== 'string') {
    throw platformError('validation', message)
  }
  return value.trim()
}

function isAvatarReference(value: string): boolean {
  if (value.startsWith('/') && !value.startsWith('//')) {
    return true
  }
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0
  } catch {
    return false
  }
}

// Kotlin `UserConstants.MIN_PASSWORD_LENGTH` / `MAX_PASSWORD_LENGTH` = 4 / 16，
// 报错文案是 `密码长度为 4-16 位`（`UserServiceImpl.requiredPassword()`）。
// 之前写成 6-16 会让 4-5 位的旧账号改密码时被拒 —— 那是个存量数据问题，
// 不靠收紧策略解决；文案也要逐字对齐，前端有按文案做分支的历史。
const MIN_PASSWORD_LENGTH = 4
const MAX_PASSWORD_LENGTH = 16

function passwordOf(value: unknown, emptyMessage: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw platformError('validation', emptyMessage)
  }
  const password = value.trim()
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw platformError(
      'validation',
      `密码长度为 ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} 位`,
    )
  }
  return password
}

function requiredText(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw platformError('validation', message)
  }
  return value.trim()
}

