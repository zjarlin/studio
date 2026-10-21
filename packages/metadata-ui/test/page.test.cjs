const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')

// 测试使用消费宿主的 Vue 与 TypeScript，避免包内维护第二套运行时。
const hostRequire = createRequire(resolve(process.cwd(), 'package.json'))
const ts = hostRequire('typescript')
const source = readFileSync(
  resolve(__dirname, '../src/useMetadataPage.ts'),
  'utf8'
)
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
}).outputText
const output = { exports: {} }
new Function('require', 'exports', compiled)(hostRequire, output.exports)
const { useMetadataPage } = output.exports
const metadata = () => ({
  version: 1,
  columns: [{ name: 'name', label: '名称', type: 'string' }],
  fields: [],
  queryFields: [
    {
      propertyName: 'name',
      parameterName: 'keyword',
      label: '关键词',
      type: 'string',
      operator: 'LIKE'
    }
  ]
})

test('刷新契约后替换查询控件并丢弃已删除参数，重置回第一页', async () => {
  let current = metadata()
  let params
  const page = useMetadataPage({
    metadata: async () => current,
    page: async (values) => {
      params = values
      return { list: [], total: 0 }
    }
  })
  page.query.value = { keyword: 'abc', removed: 'stale', enabled: false }
  await page.load()
  assert.equal(page.queryFields.value[0].label, '关键词')
  assert.deepEqual(params, { keyword: 'abc', pageNo: 1, pageSize: 10 })
  current = { ...metadata(), queryFields: [] }
  await page.search()
  assert.deepEqual(page.queryFields.value, [])
  assert.deepEqual(params, { pageNo: 1, pageSize: 10 })
  page.pageNo.value = 5
  await page.reset()
  assert.equal(page.pageNo.value, 1)
  assert.deepEqual(page.query.value, {})
})

test('旧分页响应不能覆盖新查询结果', async () => {
  const pending = []
  const page = useMetadataPage({
    metadata: async () => metadata(),
    page: () => new Promise((resolve) => pending.push(resolve))
  })
  const first = page.load()
  await Promise.resolve()
  const second = page.search()
  await Promise.resolve()
  pending[1]({ list: [{ name: 'new' }], total: 1 })
  await second
  pending[0]({ list: [{ name: 'old' }], total: 99 })
  await first
  assert.deepEqual(page.rows.value, [{ name: 'new' }])
  assert.equal(page.total.value, 1)
  assert.equal(page.loading.value, false)
})

test('失败透传且释放加载状态，不兼容版本不发起数据请求', async () => {
  const page = useMetadataPage({
    metadata: async () => ({ ...metadata(), version: 9 }),
    page: async () => {
      throw new Error('unexpected')
    }
  })
  await assert.rejects(page.load(), /version: 9/)
  assert.equal(page.loading.value, false)
  assert.match(page.error.value.message, /version: 9/)
})

test('查询栏按描述渲染，删除字段后不再输出旧控件', async () => {
  const { parse, compileScript } = hostRequire('@vue/compiler-sfc')
  const { createSSRApp, h } = hostRequire('vue')
  const { renderToString } = hostRequire('@vue/server-renderer')
  const filename = resolve(__dirname, '../src/MetadataQueryBar.vue')
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  const script = compileScript(descriptor, {
    id: 'metadata-query-test',
    inlineTemplate: true
  })
  const js = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }).outputText
  const component = { exports: {} }
  new Function('require', 'exports', js)(hostRequire, component.exports)
  const { ID_INJECTION_KEY } = hostRequire('element-plus')
  const render = (fields) => {
    const app = createSSRApp({
      render: () =>
        h(component.exports.default, {
          fields,
          modelValue: {},
          searchLabel: '查询',
          resetLabel: '重置'
        })
    })
    app.provide(ID_INJECTION_KEY, { prefix: 1, current: 0 })
    return renderToString(app)
  }
  const first = await render([{ name: 'keyword', label: '设备名称' }])
  assert.match(first, /设备名称/)
  assert.match(first, /el-input/)
  const second = await render([])
  assert.doesNotMatch(second, /设备名称|el-input/)
  assert.match(second, /查询/)
})

test('布尔条件可选，长整型参数使用文本以避免编号精度丢失', async () => {
  const page = useMetadataPage({
    metadata: async () => ({
      ...metadata(),
      queryFields: [
        {
          propertyName: 'enabled',
          parameterName: 'enabled',
          type: 'boolean',
          operator: 'EQ',
          enumValues: []
        },
        {
          propertyName: 'id',
          parameterName: 'id',
          type: 'integer',
          format: 'int64',
          operator: 'EQ'
        }
      ]
    }),
    page: async () => ({ list: [], total: 0 })
  })
  await page.load()
  assert.deepEqual(
    page.queryFields.value[0].options.map((option) => option.value),
    [true, false]
  )
  assert.equal(page.queryFields.value[1].control, 'text')
})
