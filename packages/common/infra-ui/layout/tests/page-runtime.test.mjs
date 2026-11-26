import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyUi } from '@zjarlin/cordis-ext/frontend'
import { Page } from '../frontend/page/page.ts'
import { pageRuntime } from '../frontend/page/page-runtime.ts'

class ExamplePage extends Page {
  key = 'example/runtime'
  kind = 'canvas'
  meta = { component: this.key }

  resolve() {
    throw new Error('not used')
  }
}

/** 用例只需要「身份 + 不被解析」，用同一个最小实现造多份。 */
class InlinePage extends ExamplePage {
  constructor(key) {
    super()
    this.key = key
    this.meta = { component: key }
  }
}

test('ctx.page 从容器读取页面并随页面 Fiber 回收', async () => {
  const root = new Context()
  await root.plugin(InversifyUi)
  const runtime = await root.plugin(pageRuntime)
  const page = new ExamplePage()
  const source = await root.plugin({
    name: 'example-page',
    inject: ['di'],
    apply(ctx) {
      ctx.di.bindInstance(Page, page)
    }
  })

  try {
    assert.equal(root.get('page').find('example/runtime'), page)
    assert.deepEqual(root.get('page').useAll(), [page])
    await source.dispose()
    assert.deepEqual(root.get('page').useAll(), [])
  } finally {
    await runtime.dispose()
    await root.fiber.dispose()
  }
})

/**
 * 页面是**多实现目录**：一次装多个页面必须全部留下。
 *
 * 这条用例守的是一个真实踩过的坑：宿主用 `for (const page of catalogPages) {
 * ctx.di.bindInstance(Page, page) }` 装构建期页面，而 `bindInstance` 是替换语义
 * （先 unbind 同一 token），结果 N 个页面只剩最后一个，类型检查却全绿 ——
 * 症状是「除最后一页外，菜单点进去都 404」。
 */
test('同一 Fiber 内装多个页面：必须全部留下（contribute 追加语义）', async () => {
  const root = new Context()
  await root.plugin(InversifyUi)
  const runtime = await root.plugin(pageRuntime)
  const pages = ['a', 'b', 'c'].map((key) => new InlinePage(`example/${key}`))
  const source = await root.plugin({
    name: 'example-pages',
    inject: ['di'],
    apply(ctx) {
      for (const page of pages) ctx.di.contribute(Page, page)
    }
  })

  try {
    assert.deepEqual(
      root
        .get('page')
        .useAll()
        .map((page) => page.key),
      ['example/a', 'example/b', 'example/c']
    )
    assert.equal(root.get('page').find('example/b'), pages[1])
  } finally {
    await source.dispose()
    await root.fiber.dispose()
  }
})

/** `bindInstance` 的替换语义本身不变（单值端口靠它），对照上面那条用例读才看得懂差异。 */
test('同一 Fiber 内反复 bindInstance：只剩最后一条（替换语义）', async () => {
  const root = new Context()
  await root.plugin(InversifyUi)
  const source = await root.plugin({
    name: 'example-single',
    inject: ['di'],
    apply(ctx) {
      for (const key of ['a', 'b', 'c']) ctx.di.bindInstance(Page, new InlinePage(`example/${key}`))
    }
  })

  try {
    assert.deepEqual(
      root.di.getAll(Page).map((page) => page.key),
      ['example/c']
    )
  } finally {
    await source.dispose()
    await root.fiber.dispose()
  }
})

/** 贡献点身份 = 页面身份：`contribute()` 的 id 去重与 `resolvePage()` 的查找用同一个键。 */
test('Page.id 取 key，不需要子类重复声明', () => {
  const page = new InlinePage('example/identity')
  assert.equal(page.id, 'example/identity')
  assert.equal(page.key, page.id)
})

/** 同一个 `key` 装两次是装配错误：`contribute()` 按 `id` 立即抛，不等解析时才发现。 */
test('同一 key 重复贡献页面：装配期立即抛错', async () => {
  const root = new Context()
  await root.plugin(InversifyUi)
  try {
    // Cordis 的 `plugin()` 返回自己的 thenable（不是 Promise 实例），断言就写成 await + 捕获。
    let failure
    try {
      await root.plugin({
        name: 'example-dup',
        inject: ['di'],
        apply(ctx) {
          ctx.di.contribute(Page, new InlinePage('example/dup'))
          ctx.di.contribute(Page, new InlinePage('example/dup'))
        }
      })
    } catch (error) {
      failure = error
    }
    assert.ok(failure, '重复贡献应当在装配期抛错，而不是静默留下两条')
    assert.match(String(failure), /贡献重复注册：Page#example\/dup/)
  } finally {
    await root.fiber.dispose()
  }
})
