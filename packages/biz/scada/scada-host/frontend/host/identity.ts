// 登录身份同样由宿主注入：租户、用户、令牌都不在画布模块里另存一份。
import { ref, type Ref } from 'vue'

export interface CanvasIdentity {
  tenantId?: string | number
  userId?: string | number
  accessToken?: string
}

const empty: CanvasIdentity = {}
let identity: () => CanvasIdentity = () => empty
let revision: Ref<number> = ref(0)

export function configureCanvasIdentity(options: {
  identity?: () => CanvasIdentity
  revision?: Ref<number>
}) {
  if (options.identity) identity = options.identity
  if (options.revision) revision = options.revision
}

export function canvasIdentity(): CanvasIdentity {
  return identity()
}

/** 登录/租户切换信号；桌面连接据此重建会话。 */
export function canvasIdentityRevision(): Ref<number> {
  return revision
}
