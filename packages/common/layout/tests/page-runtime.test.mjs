import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBridge } from '@zjarlin/cordis-ext/frontend'
import { Page } from '../frontend/page.ts'
import { pageRuntime } from '../frontend/page-runtime.ts'

class ExamplePage extends Page {
  key = 'example/runtime'
  kind = 'canvas'
  meta = { component: this.key }

  resolve() {
    throw new Error('not used')
  }
}

test('ctx.page 从容器读取页面并随页面 Fiber 回收', async () => {
  const root = new Context()
  await root.plugin(InversifyBridge)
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
    assert.deepEqual(root.get('page').getAll(), [page])
    await source.dispose()
    assert.deepEqual(root.get('page').getAll(), [])
  } finally {
    await runtime.dispose()
    await root.fiber.dispose()
  }
})
