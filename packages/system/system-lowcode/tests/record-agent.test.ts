import { expect, test } from 'bun:test'
import type { PageAgentOptions } from '@zjarlin/plugin-sdk/frontend'
import {
  compactRecord, describeRecord, listRecordsParameters, parseRecordQuery, parseRecordWrite,
  recordAgentContext, recordAgentPrompt, recordAgentTools, writeRecordParameters,
} from '../frontend/record-agent.ts'
import { attachLowCodePageAgentService, registerLowCodePageAgent } from '../frontend/page-agent-service.ts'

const columns = [
  { prop: 'id', label: '编号', storage: { type: 'long', generate: true, create: false, update: false } },
  { prop: 'name', label: '名称', type: 'input', search: true, searchOperator: 'like', rules: [{ required: true }] },
  { prop: 'status', label: '状态', dicData: [{ label: '开启', value: 1 }, { label: '关闭', value: 0 }] },
  { prop: 'remark', label: '备注', type: 'textarea', display: false },
  { prop: 'hidden', label: '隐藏列', hide: true },
  { prop: 'code', label: '编码', storage: { update: false } },
]

function runtime(overrides: Record<string, unknown> = {}) {
  const calls: { name: string; args: unknown[] }[] = []
  const record = (name: string, ...args: unknown[]) => { calls.push({ name, args }) }
  const value = {
    code: () => 'sample',
    title: () => '示例',
    idProp: () => 'id',
    columns: () => columns,
    fixedQuery: () => ({ deleted: '0' }),
    splitFilter: () => ({}),
    canCreate: () => true,
    canUpdate: () => true,
    canDelete: () => true,
    currentRows: () => [] as Record<string, unknown>[],
    view: () => ({ pageNo: 1, pageSize: 20, total: 0 }),
    list: async (query: Record<string, string>, pageNo: number, pageSize: number) => {
      record('list', query, pageNo, pageSize)
      return {
        total: 2,
        list: [
          { id: 1, name: '示例岗位', status: 1, remark: 'x'.repeat(400), hidden: 'secret' },
          { id: 2, name: '另一个', status: 0 },
        ],
      }
    },
    get: async (id: string | number) => {
      record('get', id)
      return { id, name: `记录${String(id)}`, status: 1 }
    },
    create: async (data: Record<string, unknown>) => { record('create', data); return { id: 3 } },
    update: async (data: Record<string, unknown>) => { record('update', data) },
    remove: async (id: string | number) => { record('remove', id) },
    reload: async () => { record('reload') },
    confirm: async (message: string) => { record('confirm', message); return true },
    ...overrides,
  }
  return { value, calls }
}

test('按页面权限暴露工具：无删除权限时不会有 delete_record', () => {
  expect(recordAgentTools(runtime().value).map(tool => tool.name))
    .toEqual(['list_records', 'create_record', 'update_record', 'delete_record'])
  expect(recordAgentTools(runtime({
    canCreate: () => false, canUpdate: () => false, canDelete: () => false,
  }).value).map(tool => tool.name)).toEqual(['list_records'])
})

test('list_records 合并固定筛选、左树范围与查询条件，只返回显示列并截断长文本', async () => {
  const { value, calls } = runtime({
    splitFilter: () => ({ parentId: '9' }),
  })
  const tool = recordAgentTools(value).find(item => item.name === 'list_records')!
  const result = await tool.execute({ query: { name: '示例', status: 1 }, pageNo: 2, pageSize: 5 }, new AbortController().signal) as {
    total: number; pageNo: number; pageSize: number; rows: Record<string, unknown>[]
  }
  expect(calls.find(call => call.name === 'list')).toEqual({
    name: 'list', args: [{ deleted: '0', parentId: '9', name: '示例', status: '1' }, 2, 5],
  })
  expect(result.total).toBe(2)
  expect(result.pageNo).toBe(2)
  expect(result.rows[0]).toMatchObject({ id: 1, name: '示例岗位', status: 1 })
  expect(result.rows[1]).toMatchObject({ id: 2, name: '另一个', status: 0 })
  expect('remark' in result.rows[0]!).toBe(false)
  expect('hidden' in result.rows[0]!).toBe(false)
  expect(result.rows[1]).toEqual({ id: 2, name: '另一个', status: 0 })
})

test('查询参数只接受登记字段与标量，分页有上限', () => {
  expect(parseRecordQuery({}, columns)).toEqual({ query: {}, pageNo: 1, pageSize: 20 })
  expect(parseRecordQuery({ query: { name: 'x', status: '' } }, columns))
    .toEqual({ query: { name: 'x' }, pageNo: 1, pageSize: 20 })
  expect(() => parseRecordQuery({ query: { missing: 'x' } }, columns)).toThrow('未登记')
  expect(() => parseRecordQuery({ query: { name: { nested: true } } }, columns)).toThrow('字符串、数字或布尔值')
  expect(() => parseRecordQuery({ pageSize: 51 }, columns)).toThrow('1–50')
  expect(() => parseRecordQuery({ pageNo: 0 }, columns)).toThrow('整数')
  expect(listRecordsParameters).toMatchObject({ type: 'object', additionalProperties: false })
})

test('写参数按动作裁剪字段：新增要求必填，修改允许部分字段并必须带主键', () => {
  const createSchema = writeRecordParameters(columns, 'id', 'create') as {
    properties: { data: { properties: Record<string, unknown>; required?: string[] } }
  }
  expect(Object.keys(createSchema.properties.data.properties)).toEqual(['name', 'status', 'remark', 'hidden', 'code'])
  expect(createSchema.properties.data.required).toEqual(['name'])
  expect(createSchema.properties.data.properties.status).toMatchObject({
    type: 'number', enum: [1, 0],
  })
  const updateSchema = writeRecordParameters(columns, 'id', 'update') as {
    properties: { data: { properties: Record<string, unknown> }; id: unknown }
  }
  expect(Object.keys(updateSchema.properties.data.properties)).toEqual(['name', 'status', 'remark', 'hidden'])
  expect(updateSchema.properties.id).toBeDefined()
  expect(parseRecordWrite({ data: { name: '新名称' } }, 'create', columns, 'id'))
    .toEqual({ data: { name: '新名称' } })
  expect(parseRecordWrite({ id: 7, data: { status: 0 } }, 'update', columns, 'id'))
    .toEqual({ id: 7, data: { status: 0 } })
  expect(() => parseRecordWrite({ data: {} }, 'create', columns, 'id')).toThrow('不能为空')
  expect(() => parseRecordWrite({ data: { id: 1 } }, 'create', columns, 'id')).toThrow('不接受字段')
  expect(() => parseRecordWrite({ id: '', data: {} }, 'update', columns, 'id')).toThrow('主键')
  expect(() => parseRecordWrite({ data: { name: { a: 1 } } }, 'create', columns, 'id')).toThrow('字符串、数字或布尔值')
})

test('delete_record 先确认再删除并刷新；取消时不出删除请求', async () => {
  const accepted = runtime({
    currentRows: () => [{ id: 4, name: '测试', status: 1 }],
  })
  const tool = recordAgentTools(accepted.value).find(item => item.name === 'delete_record')!
  const result = await tool.execute({ id: '4' }, new AbortController().signal)
  expect(result).toEqual({ ok: true, id: '4', deleted: '编号=4，名称=测试，状态=开启' })
  expect(accepted.calls.find(call => call.name === 'confirm')?.args[0]).toBe('确认删除记录：编号=4，名称=测试，状态=开启')
  expect(accepted.calls.filter(call => ['remove', 'reload'].includes(call.name))).toEqual([
    { name: 'remove', args: ['4'] }, { name: 'reload', args: [] },
  ])

  const cancelled = runtime({ confirm: async () => false })
  const deniedTool = recordAgentTools(cancelled.value).find(item => item.name === 'delete_record')!
  await expect(deniedTool.execute({ id: 4 }, new AbortController().signal)).rejects.toThrow('用户取消了删除')
  expect(cancelled.calls.some(call => call.name === 'remove')).toBe(false)
})

test('delete_record 在当前页找不到记录时通过 get 读取后再确认，没有权限直接拒绝', async () => {
  const { value, calls } = runtime()
  const tool = recordAgentTools(value).find(item => item.name === 'delete_record')!
  await tool.execute({ id: 8 }, new AbortController().signal)
  expect(calls.filter(call => call.name === 'get')).toEqual([{ name: 'get', args: [8] }])
  expect(calls.find(call => call.name === 'confirm')?.args[0]).toBe('确认删除记录：编号=8，名称=记录8，状态=开启')

  const forbidden = runtime({ canDelete: () => false })
  const noDelete = recordAgentTools(forbidden.value).find(item => item.name === 'delete_record')
  expect(noDelete).toBeUndefined()
})

test('update_record 只提交改动字段并携带主键；create_record 写入固定筛选并返回新主键', async () => {
  const { value, calls } = runtime()
  const update = recordAgentTools(value).find(item => item.name === 'update_record')!
  const result = await update.execute({ id: 2, data: { status: 0 } }, new AbortController().signal)
  expect(result).toEqual({ ok: true, id: 2, updated: ['status'] })
  expect(calls.find(call => call.name === 'confirm')?.args[0])
    .toBe('确认修改记录：编号=2，名称=记录2，状态=开启；状态=关闭')
  expect(calls.find(call => call.name === 'update')).toEqual({ name: 'update', args: [{ status: 0, id: 2 }] })

  const create = recordAgentTools(value).find(item => item.name === 'create_record')!
  expect(await create.execute({ data: { name: '新岗位', status: 0 } }, new AbortController().signal))
    .toEqual({ ok: true, id: 3 })
  expect(calls.find(call => call.name === 'create')).toEqual({
    name: 'create', args: [{ deleted: '0', name: '新岗位', status: 0 }],
  })
})

test('上下文只投影字段与权限，不包含记录；提示词指向工具名', () => {
  const { value } = runtime()
  const context = recordAgentContext(value) as {
    resource: Record<string, unknown>; fields: Record<string, unknown>[]; permissions: Record<string, boolean>; view: unknown
  }
  expect(context.resource).toEqual({ code: 'sample', title: '示例', primaryKey: 'id' })
  expect(context.fields.find(field => field.prop === 'name')).toMatchObject({
    label: '名称', search: true, searchOperator: 'like', required: true,
  })
  expect(context.fields.find(field => field.prop === 'status')).toMatchObject({
    options: [{ label: '开启', value: 1 }, { label: '关闭', value: 0 }],
  })
  expect(context.permissions).toEqual({ create: true, update: true, delete: true })
  expect(JSON.stringify(context)).not.toContain('示例岗位')
  expect(recordAgentPrompt).toContain('list_records')
  expect(recordAgentPrompt).toContain('delete_record')
  expect(recordAgentPrompt).toContain('确认')
})

test('精简记录与摘要只取显示列，字典值显示为标签', () => {
  expect(compactRecord(columns, 'id', { id: 1, name: '测试', status: 0, remark: 'x', hidden: 'secret' }))
    .toEqual({ id: 1, name: '测试', status: 0 })
  expect(String(compactRecord(columns, 'id', { id: 1, name: 'x'.repeat(400) }).name)).toHaveLength(301)
  expect(describeRecord(columns, 'id', { id: 1, name: '测试', status: 0 })).toBe('编号=1，名称=测试，状态=关闭')
  expect(describeRecord(columns, 'id', { id: 9 })).toBe('编号=9')
})

test('页面助手服务后到时补登记已挂载页面，卸载后撤销', () => {
  const registered: PageAgentOptions[] = []
  const disposers: number[] = []
  const service = {
    register(options: PageAgentOptions) {
      registered.push(options)
      return () => { disposers.push(registered.indexOf(options)) }
    },
  }
  const options = {
    id: () => 'lowcode:sample', prompt: () => '', getContext: () => ({}),
    tools: () => [],
  }
  const disposeOptions = registerLowCodePageAgent(options)
  expect(registered).toHaveLength(0)
  const detach = attachLowCodePageAgentService(service)
  expect(registered).toEqual([options as unknown as PageAgentOptions])
  disposeOptions()
  expect(disposers).toEqual([0])
  detach()
})
