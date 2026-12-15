import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { routeSpecsOf } from '@zjarlin/platform-http/backend'
import { ScadaAssetController } from '../backend/index.ts'
import { openScadaSqlite, type ScadaDatabase } from './support/database.ts'

/**
 * `/iot/scada-asset` 的**接口文档元数据**判据。
 *
 * 守的不是业务语义（那份在 `route.test.ts` 与三份 `*-service.test.ts` 里），
 * 而是「四十三条端点在接口库里有中文标题、且归属同一个分栏」。
 *
 * ## 为什么这条值得单独一个文件
 *
 * `summary` / `tags` 只写进 Elysia 的 `detail` 槽，**不参与任何运行期判断** ——
 * 写错、写漏、被后来的一次改动顺手删掉，整套用例都不会红，症状只出现在
 * 生成的 OpenAPI 文档里：卡片标题回落到 `operationId`（`getIotScadaAssetPagesCode`
 * 这种），分栏变成未分组。这是「文档掉了一个字段」里最难被人发现的那一类，
 * 因为它不影响任何功能。
 *
 * ## 为什么断言的是 `routeSpecsOf(routeApp)` 而不是 `detail` 原文
 *
 * `routeSpecsOf` 是**适配器与文档生成器共同消费**的那一份（`OpenAPI` 的 operation
 * 就是从它投影出来的）。断言 `detail` 原文只能证明「我写了这个字段」，
 * 断言投影结果才能证明「这个字段一路活到了消费者手里」——
 * `defineHttpPlugin` 里那条 `...(summary === undefined ? {} : { summary })` 一旦
 * 改成无条件写，`undefined` 会污染整张表，而只有断言 `routes` 的用例会红。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/**
 * 容器装配出来的真 Controller。
 *
 * 与 `scada-di.test.ts` 同一个装配方式（`InversifyBackend` + 宿主绑定的那条连接）：
 * 这条路顺带证明「文档字段没有让 Controller 多要一个依赖」——
 * 如果哪天有人为了拿 tag 去注入一个服务，这里的构造会先红。
 */
async function controller(): Promise<ScadaAssetController> {
  const database = await openScadaSqlite()
  opened.push(database)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, database.db)
  return root.di.get(ScadaAssetController)
}

describe('/iot/scada-asset 的接口文档元数据', () => {
  test('四十三条端点每条都有中文 summary，且分栏恒为「组态资产」', async () => {
    const routes = routeSpecsOf((await controller()).routeApp)

    // 总数先钉住：43 是 Kotlin `installEndpoints()` 的端点数。少了说明有人删了
    // 一条端点（那件事在 `scada-di.test.ts` 已经被守着，这里再钉一次是为了让
    // 「下面这个循环只跑了 20 次」也能被发现）。
    expect(routes).toHaveLength(43)

    for (const route of routes) {
      const id = `${route.method} ${route.path}`
      // 非空且不是纯空白：`detail: { summary: '' }` 与「没写」在文档里同样是
      // 回到 `operationId`，而空串更容易被认为是「有意不写」。
      expect(typeof route.summary).toBe('string')
      expect((route.summary ?? '').trim().length).toBeGreaterThan(0)
      // 分栏**只有一个词**。断言成数组而不是 `toContain`：多写一个 tag
      // 会让这条端点在接口库里出现两次（一次在每个分栏下），那正是要防的。
      expect({ id, tags: route.tags }).toEqual({ id, tags: ['组态资产'] })
    }
  })

  test('summary 互不相同：四十三条是四十三个动作，没有复制粘贴出来的重名', async () => {
    const summaries = routeSpecsOf((await controller()).routeApp).map((route) => route.summary)

    // 重名不是「文档难看」而是「有两张卡片的标题一样，点开才知道是哪一条」。
    // 最容易发生的方式是复制上一行改路径忘改文案 —— 这里当场拦下。
    expect(new Set(summaries).size).toBe(summaries.length)
  })

  test('文档字段不携带 anonymous：这个包一条匿名端点都没有', async () => {
    const routes = routeSpecsOf((await controller()).routeApp)

    // 反方向断言：`detail` 是单槽，写文档字段时顺手把 `anonymous` 丢了（或反过来
    // 多写一个）不会有任何报错 —— 前者让匿名探测从 401 变成 200，后者从 401
    // 变成 200 且真的放行。这里钉住「本包全部要令牌」这一条既定事实。
    for (const route of routes) {
      expect({ id: `${route.method} ${route.path}`, anonymous: route.anonymous })
        .toEqual({ id: `${route.method} ${route.path}`, anonymous: undefined })
    }
  })
})
