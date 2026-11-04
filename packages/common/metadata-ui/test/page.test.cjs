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
const querySource = readFileSync(
  resolve(__dirname, '../src/metadata-query.ts'),
  'utf8'
)
const queryCompiled = ts.transpileModule(querySource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
}).outputText
const queryOutput = { exports: {} }
new Function('require', 'exports', queryCompiled)(
  hostRequire,
  queryOutput.exports
)
const { metadataQueryRules, metadataQueryOption } = queryOutput.exports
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

test('查询字段映射为 form-create rule，结束参数单独成规则', () => {
  const rules = metadataQueryRules([
    { name: 'keyword', label: '设备名称' },
    { name: 'enabled', label: '启用', control: 'boolean' },
    {
      name: 'count',
      label: '数量',
      control: 'number'
    },
    {
      name: 'createdAt',
      label: '创建时间',
      control: 'datetime',
      endParameterName: 'createdAtEnd'
    }
  ])
  assert.deepEqual(
    rules.map((rule) => [rule.field, rule.type]),
    [
      ['keyword', 'input'],
      ['enabled', 'select'],
      ['count', 'inputNumber'],
      ['createdAt', 'datePicker'],
      ['createdAtEnd', 'datePicker']
    ]
  )
  assert.equal(rules[1].options[0].value, true)
  assert.equal(rules[3].props.type, 'datetime')
  assert.equal(rules[3].props.valueFormat, 'YYYY-MM-DD HH:mm:ss')
  assert.equal(rules[4].title, '创建时间（结束）')
})

test('form-create 选项接管查询、重置按钮与加载态', () => {
  const option = metadataQueryOption('查询', '重置', true)
  assert.equal(option.form.inline, true)
  assert.equal(option.submitBtn.innerText, '查询')
  assert.equal(option.submitBtn.loading, true)
  assert.equal(option.resetBtn.innerText, '重置')
  assert.equal(option.resetBtn.show, true)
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
