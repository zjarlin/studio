import { afterEach, expect, test } from 'vitest'
import {
  applyMenuAccess,
  beginMenuAssembly,
  beginMenuRetries,
  endMenuRetries,
  failMenuAssembly,
  finishMenuAssembly,
  isPathAccessible,
  menuAccessPending,
  menuAssemblyError,
  resetMenuAccess
} from './access'

afterEach(resetMenuAccess)

test('授权只跟随生效菜单，隐藏页面与旧首页地址没有额外豁免', () => {
  expect(isPathAccessible('/configured/start')).toBe(true)
  const paths = ['/configured/start', '/configured/detail/:id']
  applyMenuAccess(
    [
      { id: 1, type: 2, path: paths[0], name: '首页' },
      { id: 2, type: 2, path: paths[1], name: '详情', visible: false }
    ],
    paths
  )
  expect(isPathAccessible(paths[0])).toBe(true)
  expect(isPathAccessible(paths[1])).toBe(true)
  expect(isPathAccessible('/home')).toBe(false)
  expect(isPathAccessible('/configured/unauthorized')).toBe(false)
  applyMenuAccess([], [])
  expect(isPathAccessible(paths[0])).toBe(false)
  expect(isPathAccessible('/')).toBe(true)
  expect(isPathAccessible('/user/profile')).toBe(true)
})

// 冷启动直接打开深层地址时首帧必然命中兜底路由：装配期间不能显示 404。
// 回归：曾经把「路由还没注册」当成「页面不存在」，刷新 #/iot/device 会先摆 2.5～9 秒的 404。
test('菜单装配完成前兜底路由不算 404', () => {
  // 首次装配前：授权集合是 null。
  expect(menuAccessPending.value).toBe(true)
  applyMenuAccess(
    [{ id: 1, type: 2, path: '/configured/start', name: '首页' }],
    ['/configured/start']
  )
  // 授权集合就绪、装配还没收尾：路由可能仍在重新解析，仍然算装配中。
  beginMenuAssembly()
  expect(menuAccessPending.value).toBe(true)
  finishMenuAssembly()
  expect(menuAccessPending.value).toBe(false)
  // 并发装配：先返回的那次不能提前收尾。
  beginMenuAssembly()
  beginMenuAssembly()
  finishMenuAssembly()
  expect(menuAccessPending.value).toBe(true)
  finishMenuAssembly()
  expect(menuAccessPending.value).toBe(false)
})

test('装配失败收尾后兜底路由要回到真正的 404，且失败原因不残留', () => {
  applyMenuAccess([], [])
  beginMenuAssembly()
  // catch 分支：菜单为空 + 收尾。
  resetMenuAccess()
  finishMenuAssembly()
  expect(menuAccessPending.value).toBe(true) // accessiblePaths === null 仍然算装配中
  applyMenuAccess([], [])
  expect(menuAccessPending.value).toBe(false)

  // 归零之后确实按真实 404 处理。
  applyMenuAccess(
    [{ id: 1, type: 2, path: '/configured/start', name: '首页' }],
    ['/configured/start']
  )
  expect(isPathAccessible('/configured/start')).toBe(true)
  expect(isPathAccessible('/nope')).toBe(false)
})

// 回归：后端部署重启窗口里 get-permission-info 拿到 502，菜单为空。
// 此时把深层地址渲染成「404 页面未找到」是错的（用户刚进 app 就看见 404）。
// 兜底页改渲染错误态 + 重试；且装配失败不能因「空菜单」把用户从当前地址重定向走。
test('装配失败时兜底页显示错误态，不当成页面不存在', () => {
  beginMenuAssembly()
  applyMenuAccess([], [])
  failMenuAssembly('菜单加载失败')
  finishMenuAssembly()
  expect(menuAccessPending.value).toBe(false)
  expect(menuAssemblyError.value).toBe('菜单加载失败')
  // 失败态下任意地址都不能被判成「已授权但不存在」而重定向到首页。
  expect(isPathAccessible('/iot/device')).toBe(true)
})

test('新一轮装配开始要清掉上一次的失败原因', () => {
  failMenuAssembly('菜单加载失败')
  expect(menuAssemblyError.value).toBe('菜单加载失败')
  beginMenuAssembly()
  expect(menuAssemblyError.value).toBe('')
  expect(menuAccessPending.value).toBe(true)
})

// 重试窗口：部署重启这类一两次就好的失败，重试期间必须继续显示加载态，
// 不能先闪一下「菜单加载失败」再去纠正。
test('自动重试窗口内继续显示加载态，重试成功后失败原因清除', () => {
  beginMenuAssembly()
  applyMenuAccess([], [])
  failMenuAssembly('菜单加载失败')
  finishMenuAssembly()
  expect(menuAccessPending.value).toBe(false)
  expect(menuAssemblyError.value).toBe('菜单加载失败')

  beginMenuRetries()
  expect(menuAccessPending.value).toBe(true)
  // 重试成功：菜单到手、失败原因清空。
  beginMenuAssembly()
  applyMenuAccess([{ id: 1, type: 2, path: '/iot/device', name: '设备' }], ['/iot/device'])
  finishMenuAssembly()
  endMenuRetries(false)
  expect(menuAccessPending.value).toBe(false)
  expect(menuAssemblyError.value).toBe('')
  expect(isPathAccessible('/iot/device')).toBe(true)

  // 重试全部失败：错误态重现。
  failMenuAssembly('菜单加载失败')
  beginMenuRetries()
  endMenuRetries(true)
  expect(menuAssemblyError.value).toBe('菜单加载失败')
  expect(menuAccessPending.value).toBe(false)
})

// 回归：重试窗口必须从第一次装配就开始。
// 实测（生产产物）曾经是「等首次失败后才 beginMenuRetries」，于是首次失败到第一次重试
// 之间的 1.2s 里兜底页先渲染出「菜单加载失败」，随后又跳回骨架屏 —— 一次假错误闪烁。
// 窗口先开的话，首次失败时 pending 仍为 true，兜底页只可能是加载态。
test('重试窗口先于首次装配开启时，首次失败当场不出现错误态', () => {
  beginMenuRetries()
  beginMenuAssembly()
  applyMenuAccess([], [])
  failMenuAssembly('菜单加载失败')
  finishMenuAssembly()
  // 装配收尾了，但重试窗口还在：仍然是加载态，不会闪错误页。
  expect(menuAccessPending.value).toBe(true)
  expect(menuAssemblyError.value).toBe('菜单加载失败')

  // 重试成功：失败原因清除、加载态结束。
  beginMenuAssembly()
  applyMenuAccess([{ id: 1, type: 2, path: '/iot/device', name: '设备' }], ['/iot/device'])
  finishMenuAssembly()
  endMenuRetries(false)
  expect(menuAccessPending.value).toBe(false)
  expect(menuAssemblyError.value).toBe('')
})

// 并发装配（布局挂载 + 菜单变更事件）：任一窗口结束不能清掉仍在重试那次的失败原因。
test('并发重试窗口按计数收尾，先结束的那次不清失败原因', () => {
  beginMenuRetries()
  beginMenuRetries()
  beginMenuAssembly()
  applyMenuAccess([], [])
  failMenuAssembly('菜单加载失败')
  finishMenuAssembly()
  endMenuRetries(false)
  // 还有一个窗口在跑：仍是加载态，失败原因不能被先结束的那次抹掉。
  expect(menuAccessPending.value).toBe(true)
  expect(menuAssemblyError.value).toBe('菜单加载失败')
  endMenuRetries(true)
  expect(menuAccessPending.value).toBe(false)
  expect(menuAssemblyError.value).toBe('菜单加载失败')
})
