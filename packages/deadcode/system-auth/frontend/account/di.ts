import { Single } from '@zjarlin/cordis-ext/frontend'
import {
  HOST_ACCOUNT,
  type HostAccountPort
} from '@zjarlin/ui-ports/shared/account'
import { accountState, loadProfile, logout } from './account.ts'

/**
 * 把账号实现挂到基础设施端口 `host:account`。
 *
 * 布局与基础控件只读端口，不认识本功能包；最小宿主没装 `system-auth` 时
 * `@zjarlin/ui-ports/host/account` 给出空快照，壳仍能渲染。
 */
@Single(HOST_ACCOUNT)
export class BrowserAccountBean implements HostAccountPort {
  static readonly cordisValue = (value: BrowserAccountBean) => ({ value })

  getState = () => accountState
  loadProfile = (options?: { force?: boolean }) => loadProfile(options)
  logout = () => logout()
}
