import { afterEach, describe, expect, test } from 'bun:test'
import { principal } from '@zjarlin/platform-http-contract/shared'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { HttpPlugin } from '@zjarlin/platform-http/backend'
import { DriverController } from '../backend/controller/driver-controller.ts'
import { RuntimeDriverService } from '../backend/runtime/service.ts'
import type { IotDriverHealthVO, IotDriverMatchVO, IotDriverVO } from '../shared/index.ts'
import { openSqlitePort, runtimeSource } from './support/runtime-driver-fixture.ts'

/**
 * `/iot/driver` 的**目录投影契约**：运行期驱动只有在启用后才进入 HTTP 目录。
 *
 * ## 为什么直接走 HTTP 路由而不是只调目录纯函数
 *
 * `DriverController.directory()` 自己完成「读启用行 → 合并内置声明 → 按注册表可见性
 * 过滤」三步。只测 `visibleDriversWithRuntime()` 会漏掉控制器是不是真的把库传给
 * 了目录函数；只测 `/iot/driver/runtime/list` 又只证明阵列有一张卡，不能证明协议下拉
 * 与试连已经看见它。这里用真 SQLite、真 `RuntimeDriverService` 写状态，再从
 * `routeApp.handle()` 读 `/list`、`/match`、`/test`，守的是用户实际调用到的链路。
 *
 * ## 为什么每个用例独立开库
 *
 * 启用状态是整条链里唯一会改变目录结果的输入。共享一个库时，前一条用例留下的
 * 启用行会让下一条用例的「停用后不可见」失去意义；夹具还会把不同断言的失败混在
 * 一起。所以每个用例自己 `openSqlitePort()`，并在 `afterEach` 关闭。
 *
 * 请求路径按真实适配器的形状带 `/admin-api`，但传给 `handle()` 的 `path` 仍是去掉
 * API 前缀后的 `/iot/driver/...` —— 与仓库既有控制器用例的调用约定一致。
 */

const ROUTE_KEY = '/iot/driver'
const PROTOCOL = 'contract-line'
const DRIVER_KEY = `plc4x:${PROTOCOL}`
const CONNECTION_URL = `${PROTOCOL}:tcp://127.0.0.1:9100`

const disposals: (() => Promise<void>)[] = []

afterEach(async () => {
  while (disposals.length > 0) await disposals.pop()?.()
})

interface Harness {
  readonly app: HttpPlugin<HttpContext>
  readonly runtime: RuntimeDriverService
}

/** 每个用例各开一份内存 SQLite；这里不使用共享可变夹具。 */
async function harness(): Promise<Harness> {
  const fixture = await openSqlitePort()
  disposals.push(fixture.dispose)
  return {
    app: new DriverController(fixture.port).routeApp,
    runtime: new RuntimeDriverService(fixture.port),
  }
}

/** 驱动目录只要求登录；权限写入不在本文件覆盖范围内。 */
const reader = (): HttpContext => httpContextOf(principal({ userId: 2, permissions: ['iot:driver:read'] }))

function httpContextOf(value: ReturnType<typeof principal>): HttpContext {
  return { principal: value, visitTenantId: value.tenantId ?? null, accessToken: null }
}

async function call(
  app: HttpPlugin<HttpContext>,
  path: string,
  query?: string,
): Promise<unknown> {
  const url = `http://localhost/admin-api${path}${query === undefined ? '' : `?${query}`}`
  const request = new Request(url)
  return await app.handle({
    request,
    path,
    query: new URL(request.url).searchParams,
    context: reader(),
  })
}

/** 只取运行期用例协议对应的目录项，避免受内置目录数量变化影响。 */
async function contractLineRows(app: HttpPlugin<HttpContext>): Promise<readonly IotDriverVO[]> {
  const list = await call(app, `${ROUTE_KEY}/list`) as readonly IotDriverVO[]
  return list.filter((driver) =>
    driver.driverKey === DRIVER_KEY || driver.protocolKeys?.includes(PROTOCOL) === true)
}

describe('/iot/driver 的启停与运行期目录', () => {
  test('停用草稿不进入 HTTP 驱动目录', async () => {
    const { app, runtime } = await harness()

    const created = await runtime.create({ source: runtimeSource(), name: '目录契约草稿' })
    expect(created).toMatchObject({ protocol: PROTOCOL, enabled: false })

    // 这条用例证明「新建草稿」不会因为落库就改变 HTTP 目录；启用是一条独立动作。
    expect(await contractLineRows(app)).toEqual([])
  })

  test('启用后 HTTP 目录包含运行期驱动与协议键', async () => {
    const { app, runtime } = await harness()
    const created = await runtime.create({ source: runtimeSource(), name: '目录契约草稿' })

    const enabled = await runtime.enable(created.id)
    expect(enabled.enabled).toBe(true)

    // 这条用例证明启用动作真的改变了 HTTP 目录，而不只是让卡片变绿。
    const rows = await contractLineRows(app)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      driverKey: DRIVER_KEY,
      protocolKeys: [PROTOCOL],
      registered: true,
    })
  })

  test('match 端点按真实形状返回，且已启用运行期协议不再 404', async () => {
    const { app, runtime } = await harness()
    const created = await runtime.create({ source: runtimeSource(), name: '目录契约草稿' })
    await runtime.enable(created.id)

    const matched = await call(app, `${ROUTE_KEY}/match`, `protocolKey=${PROTOCOL}`) as IotDriverMatchVO
    // `matchOf()` 没有 `drivers` 字段：它的候选来自编解码能力清单，运行期协议没有
    // 静态能力项，所以这里真实结果就是零候选、不可自动绑定。
    expect(matched).toEqual({
      protocolKey: PROTOCOL,
      autoBindable: false,
      candidates: [],
    })

    // 匹配响应本身不暴露目录项，用同一控制器的 `/list` 证明目录确实命中了运行期协议。
    expect((await contractLineRows(app)).map((driver) => driver.driverKey)).toEqual([DRIVER_KEY])
  })

  test('test 端点把启用后的运行期 key 当作已注册驱动，未注册 key 才是 404', async () => {
    const { app, runtime } = await harness()
    const created = await runtime.create({ source: runtimeSource(), name: '目录契约草稿' })
    await runtime.enable(created.id)

    const health = await call(
      app,
      `${ROUTE_KEY}/test`,
      `driverKey=${encodeURIComponent(DRIVER_KEY)}&url=${encodeURIComponent(CONNECTION_URL)}`,
    ) as IotDriverHealthVO
    expect(health).toMatchObject({
      driverKey: DRIVER_KEY,
      status: 'DOWN',
    })
    // 纯 HTTP 测试进程没有 PLC_PROBE；DOWN 说明驱动已被识别，只是在当前进程不能试连。
    expect(health.message).toContain('采集 worker')

    await expect(call(
      app,
      `${ROUTE_KEY}/test`,
      `driverKey=${encodeURIComponent('plc4x:not-registered')}`,
    )).rejects.toMatchObject({ kind: 'notFound', status: 404 })
  })

  test('停用后 HTTP 目录再次移除该运行期驱动', async () => {
    const { app, runtime } = await harness()
    const created = await runtime.create({ source: runtimeSource(), name: '目录契约草稿' })
    await runtime.enable(created.id)
    expect(await contractLineRows(app)).toHaveLength(1)

    const disabled = await runtime.disable(created.id)
    expect(disabled.enabled).toBe(false)

    // 这条用例证明停用与启用是双向可观察的：同一条 HTTP `/list` 请求从有条目回到无条目。
    expect(await contractLineRows(app)).toEqual([])
  })
})
