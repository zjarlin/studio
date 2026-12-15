import assert from 'node:assert/strict'
import test from 'node:test'
import { defineComponent } from 'vue'
import { CanvasPage, ComponentPage, MetadataPage, MountPage } from '../frontend/page/page.ts'

const context = {
  params: { id: '7' },
  query: { tab: 'overview' },
  signal: new AbortController().signal
}

test('组件页面把异步组件 loader 归一成 PageView', async () => {
  const component = defineComponent({ name: 'ExampleComponentPage' })
  const page = new ComponentPage({
    key: 'example/items',
    loader: async () => ({ default: component })
  })

  assert.equal(page.kind, 'component')
  assert.equal(page.meta.component, 'example/items')
  const view = await page.resolve(context)
  assert.equal(view.kind, 'component')
  assert.equal(view.component, page.routeComponent)
})

test('低代码页面把文档交给统一渲染器', async () => {
  const renderer = defineComponent({ name: 'MetadataRenderer' })
  const document = { resource: 'example', columns: [] }
  const page = new MetadataPage({
    key: 'runtime/example',
    renderer,
    load: async (received) => ({ document, query: received.query })
  })

  const view = await page.resolve(context)
  assert.equal(view.kind, 'metadata')
  assert.equal(view.component, renderer)
  assert.deepEqual(view.props?.document, {
    document,
    query: { tab: 'overview' }
  })
  assert.equal(view.props?.page, page)
})

test('画布页面与低代码页面使用同一个 PageView 形状', async () => {
  const renderer = defineComponent({ name: 'CanvasRenderer' })
  const page = new CanvasPage({
    key: 'canvas/example',
    renderer,
    load: () => ({ nodes: [{ id: 'root' }] })
  })

  const view = await page.resolve(context)
  assert.equal(view.kind, 'canvas')
  assert.equal(view.component, renderer)
  assert.deepEqual(view.props?.document, { nodes: [{ id: 'root' }] })
})

test('mount 页面（运行期二进制插件）适配为同一个组件页', () => {
  const page = new MountPage({
    key: 'std-plugin-example/dashboard',
    mount: () => () => {}
  })
  assert.equal(page.kind, 'component')
  assert.equal(page.meta.component, 'std-plugin-example/dashboard')
  const view = page.resolve(context)
  assert.equal(view.kind, 'component')
  assert.equal(view.component, page.routeComponent)
})
