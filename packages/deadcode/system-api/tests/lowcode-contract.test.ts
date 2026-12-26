import { describe, expect, test } from 'bun:test'
import {
  LowcodeContractResolver,
  defaultedPropertiesOf,
  isWritable,
  modelContractKey,
  validateModelValues,
  type LowcodeContractSource,
} from '../backend/index.ts'
import { useModelDescriptors, type ModelDescriptor } from '@zjarlin/tgm-ext/backend'

/**
 * `LowcodeContractResolver` 的**端口协议**测试。
 *
 * 这里不碰数据库：本文件证明的是「解析器怎么对待来源给它的东西」，而
 * 「来源本身读得对不对」由真库用例守（`system-post` / `system-user` /
 * `system-tenant` 的写侧用例都走 `grmContractSource` —— 它是**唯一**的实现，
 * 见 `lowcode-contract.ts` 文件头）。
 *
 * 为什么端口要单独测：解析器带**进程级无失效缓存**，而缓存写错的表现是
 * 「部署后改了契约但校验还是旧的」——它在单测里只表现为一个 Map 命中，
 * 在真部署里表现为「字段改了、400 还是旧的」，中间隔着一次发布。
 */

/**
 * 按 **owner** 登记一份描述符，返回幂等的卸载函数。
 *
 * ## 为什么不能用 `modelOfDescriptor(...)`（2026-12-04 实测的跨文件污染）
 *
 * `modelOfDescriptor` 的缓存只有**名字**一个键（`BUILT_MODELS.get(name)` 命中就返回），
 * 而它服务的是**静态**实体 —— 那些名字在一个进程里只对应一份结构。
 *
 * 用例里就不成立了：本文件为了验「`className` 能对上就给默认值豁免」，登记了一份
 * **三列**的最小 `OperateLog`；同一进程里 `system-logger` 的用例要的是**真实**的
 * 十五列 `OperateLog`。后者撞上缓存，拿到的是那份三列影子，于是：
 *
 * ```
 * tgm-ext: 模型 OperateLog 没有属性 createTime, updateTime, updater, … 无法声明投影
 * ```
 *
 * 症状只在**两个包一起跑**时出现（`bun test system-api/tests system-logger/tests`：
 * 232 pass / 29 fail），单独跑各自全绿 —— 正是 ts-grm 那份全局 Map 只进不出的典型表现。
 *
 * `useModelDescriptors(owner, …)` 是既有的、专门为这件事存在的入口（低代码动态表
 * 用的就是它）：按 owner 分组、返回 disposer、`descriptorOfModelNamed()` 先查这些
 * 分组。用它登记之后，本文件不再往 `BUILT_MODELS` 里塞影子。
 *
 * 模型本身不建：这里只验「描述符投影」这一层（`defaultedPropertiesOf` 与
 * `defaultedPropertiesOfClass` 都只读描述符），而 `modelOfDescriptor` 还会往
 * ts-grm 的模块级 `ALL_MODEL_MAP` 里塞一份 —— 那条 Map 连 owner 都没有。
 */
function owned(name: string, descriptors: readonly ModelDescriptor[]): { release: () => void } {
  const release = useModelDescriptors(`system-api-tests/${name}`, descriptors)
  return { release }
}

/**
 * 一份最小契约 JSON。
 *
 * 字段名逐字对齐 `LsiLowcodeRoute` 的投影（`route.properties[].name` 等）：
 * 写成别的键会让用例走「属性被 `filter(null)` 丢掉」那条分支，
 * 于是断言 `properties.length` 时全绿而校验器其实什么都没看到。
 */
const ROUTE = {
  modelCode: 'post',
  className: 'Post',
  properties: [
    {
      name: 'code',
      required: true,
      identifier: false,
      createWritable: true,
      updateWritable: true,
      maxLength: 8,
      enumValues: [],
      description: '岗位编码',
    },
    {
      name: 'status',
      required: true,
      identifier: false,
      createWritable: true,
      updateWritable: true,
      maxLength: null,
      enumValues: ['0', '1'],
      description: '状态',
    },
    {
      name: 'id',
      required: true,
      identifier: true,
      createWritable: true,
      updateWritable: true,
      maxLength: null,
      enumValues: [],
      description: null,
    },
  ],
}

/** 一个只回固定正文的来源，并记录被问了几次（缓存判据）。 */
function sourceOf(raw: unknown): LowcodeContractSource & { readonly calls: () => number } {
  let calls = 0
  return {
    async routeConfigOf() {
      calls += 1
      return raw
    },
    calls: () => calls,
  }
}

describe('契约来源的端口协议', () => {
  test('JSON 文本与已解析对象两种形态都收（PostgreSQL jsonb / sql.js TEXT）', async () => {
    // 同一个契约、两种驱动的交回形态：`pg` 给对象、`sql.js` 给字符串。
    // 只认一种的后果是「单机包在第一次写请求上才炸」，而那台机器通常没有 JVM 对拍。
    const text = new LowcodeContractResolver(sourceOf(JSON.stringify(ROUTE)))
    const object = new LowcodeContractResolver(sourceOf(ROUTE))
    expect(await text.requireModel('post')).toEqual(await object.requireModel('post'))
  })

  test('缺行是 500 级错误，文案带契约键（不是 400、不是 404）', async () => {
    const resolver = new LowcodeContractResolver(sourceOf(null))
    let thrown: unknown = null
    try {
      await resolver.requireModel('post')
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe('运行时低代码契约不存在：MODEL:post，请先发布最新元数据')
    // 不加 `platformError` 的 `kind`：部署事故走 500，而不是被翻译成 400。
    expect(thrown).not.toHaveProperty('kind')
  })

  test('坏 JSON / 非对象都点名契约键，而不是抛 JSON 的原始 SyntaxError', async () => {
    const broken = new LowcodeContractResolver(sourceOf('{ not json'))
    await expect(broken.requireModel('post')).rejects.toThrow(
      '运行时低代码契约类型错误，route_config 不是合法 JSON：MODEL:post',
    )
    const array = new LowcodeContractResolver(sourceOf([ROUTE]))
    await expect(array.requireModel('post')).rejects.toThrow(
      '运行时低代码契约类型错误，模型契约不是对象：MODEL:post',
    )
  })

  test('缓存是进程级的：第二次 requireModel 不再问来源，peek() 也能拿到', async () => {
    const source = sourceOf(ROUTE)
    const resolver = new LowcodeContractResolver(source)
    expect(resolver.peek('post')).toBeUndefined()
    const first = await resolver.requireModel('post')
    const second = await resolver.requireModel('post')
    // 同一个对象（不是等价副本）：契约在进程里只解释一次。
    expect(second).toBe(first)
    expect(source.calls()).toBe(1)
    expect(resolver.peek('post')).toBe(first)
    expect(modelContractKey('post')).toBe('MODEL:post')
  })

  test('契约键按模型码拼，不同模型各缓存一份', async () => {
    const source = sourceOf(ROUTE)
    const resolver = new LowcodeContractResolver(source)
    await resolver.requireModel('post')
    await resolver.requireModel('systemDept')
    expect(source.calls()).toBe(2)
    expect([...new Set([resolver.peek('post')?.contractKey, resolver.peek('systemDept')?.contractKey])])
      .toEqual(['MODEL:post', 'MODEL:systemDept'])
  })
})

describe('契约的校验语义（与上面同一份属性表）', () => {
  test('必填只认 required + 可写 + 非标识；标识属性缺失不报', async () => {
    const contract = await new LowcodeContractResolver(sourceOf(ROUTE)).requireModel('post')
    // `id` 也是 required，但它是 identifier —— 缺失不该报。
    expect(() => validateModelValues(contract, 'CREATE', new Map())).toThrow(
      '字段 code 不能为空；字段 status 不能为空',
    )
  })

  test('maxLength 与 enumValues 对「没给」不校验，给了才校验', async () => {
    const contract = await new LowcodeContractResolver(sourceOf(ROUTE)).requireModel('post')
    const ok = new Map<string, unknown>([['code', 'abcdefgh'], ['status', '1']])
    expect(() => validateModelValues(contract, 'CREATE', ok)).not.toThrow()
    const tooLong = new Map<string, unknown>([['code', 'abcdefghi']])
    expect(() => validateModelValues(contract, 'CREATE', tooLong)).toThrow(
      '岗位编码长度不能超过 8；字段 status 不能为空',
    )
    const badEnum = new Map<string, unknown>([['code', 'a'], ['status', '9']])
    expect(() => validateModelValues(contract, 'CREATE', badEnum)).toThrow(
      '字段 status 的值必须是 0,1 之一',
    )
  })

  test('UPDATE 阶段只把「键在且值为 null」算缺（只提交 id 是合法的）', async () => {
    const contract = await new LowcodeContractResolver(sourceOf(ROUTE)).requireModel('post')
    // 182 实测 `PUT /update {"id":105}` 是 200：UPDATE 阶段「缺失」不等于「空」。
    expect(() => validateModelValues(contract, 'UPDATE', new Map([['id', '105']]))).not.toThrow()
    expect(() => validateModelValues(contract, 'UPDATE', new Map([['code', null]]))).toThrow(
      '字段 code 不能为空',
    )
    // 同一份输入在 CREATE 阶段是「缺失 + 空」两条都算缺。
    expect(() => validateModelValues(contract, 'CREATE', new Map([['code', null]]))).toThrow(
      '字段 code 不能为空；字段 status 不能为空',
    )
  })

  test('有默认值的必填列不报：`deleted` 的 @Default("0") 与 JVM 同判', async () => {
    // 契约里 `deleted` 是 required + createWritable，实体上是
    // `{ type: "integer", default: 0 }`（`LOGICAL_DELETED`）。JVM 的判据是
    // 「`defaultValueRef != null` ⇒ 不校验」，所以 `create {}` 的文案里没有它
    // （干净库实测：`字段 action 不能为空；字段 bizId 不能为空；…`）。
    const route = {
      modelCode: 'operateLog',
      className: 'OperateLog',
      properties: [
        {
          name: 'deleted', required: true, identifier: false,
          createWritable: true, updateWritable: true,
          maxLength: null, enumValues: [], description: null,
        },
        {
          name: 'action', required: true, identifier: false,
          createWritable: true, updateWritable: true,
          maxLength: null, enumValues: [], description: null,
        },
      ],
    }
    const contract = await new LowcodeContractResolver(sourceOf(route)).requireModel('operateLog')
    // 契约里的 `className` 是 `OperateLog`，而那个模型**没登记**在本用例的进程里
    //（`system-api` 不 import 实体声明）⇒ 默认值集合是空 ⇒ 两条都报。
    // 这条同时钉住「核不上类名时回空集、不抛错」：运行期登记的表也走这条路。
    expect(() => validateModelValues(contract, 'CREATE', new Map()))
      .toThrow('字段 deleted 不能为空；字段 action 不能为空')

    // 登记一份同名**描述符**，让 `className` 能对上。用 owner 分组而不是
    // `modelOfDescriptor()`：后者会把这份三列影子留在进程级 `BUILT_MODELS` 里，
    // 把同进程 `system-logger` 的真实 15 列 `OperateLog` 挡住（见 `owned()` 的注释）。
    const { release } = owned('operate-log-defaulted', [{
      name: 'OperateLog',
      tableName: 'system_operate_log',
      columns: {
        id: { type: 'bigint', name: 'id', primary: true },
        deleted: { type: 'integer', name: 'deleted', default: 0 },
        action: { type: 'varchar', name: 'action' },
      },
    }])
    try {
      // 换个来源实例重新解释（resolver 的缓存是**实例级**的，同一个 resolver 不会重算）。
      const withModel = await new LowcodeContractResolver(sourceOf(route)).requireModel('operateLog')
      expect([...withModel.defaulted]).toEqual(['deleted'])
      // `deleted` 有默认值 ⇒ 只报 action 一条。
      expect(() => validateModelValues(withModel, 'CREATE', new Map()))
        .toThrow('字段 action 不能为空')
      // 提交了真值（`deleted: 1`）也不报（JVM 上 200，回显 1、库里写 0）。
      expect(() => validateModelValues(
        withModel,
        'CREATE',
        new Map<string, unknown>([['deleted', 1], ['action', '/x']]),
      )).not.toThrow()
      // UPDATE 阶段**不**享受默认值豁免（Kotlin `hasDefaultValue` 首行就是
      // `if (phase == UPDATE) return false`）：显式把必填列清空仍然要报。
      expect(() => validateModelValues(withModel, 'UPDATE', new Map([['deleted', null]])))
        .toThrow('字段 deleted 不能为空')
    } finally {
      release()
    }
  })

  test('`defaultedPropertiesOf` 从模型描述符投影，只认带 default 的列', () => {
    // 本文件守的是**端口协议**（见文件头）：这里不碰真实体声明，只用一份
    // 最小描述符登记一个模型，验证「投影规则」本身。
    // 「`OperateLog.deleted` 的 default 真的是 0」由真库用例守 ——
    // `system-logger/tests/logger-write.test.ts` 的 `create {}` 文案里没有 `deleted`。
    const { release } = owned('probe-defaulted', [
      {
        name: 'ProbeDefaulted',
        tableName: 'probe_defaulted',
        columns: {
          id: { type: 'bigint', name: 'id', primary: true },
          deleted: { type: 'integer', name: 'deleted', default: 0 },
          name: { type: 'varchar', name: 'name' },
        },
      },
      {
        name: 'ProbeUndefaulted',
        tableName: 'probe_undefaulted',
        columns: {
          id: { type: 'bigint', name: 'id', primary: true },
          deleted: { type: 'integer', name: 'deleted' },
        },
      },
    ])
    try {
      // 只回带 `default` 的列；没有默认值的列不进集合。
      expect([...defaultedPropertiesOf('ProbeDefaulted')]).toEqual(['deleted'])
      // 一个 default 都没有时回**空集**而不是 `undefined`（调用方直接传第四参）。
      expect([...defaultedPropertiesOf('ProbeUndefaulted')]).toEqual([])
    } finally {
      release()
    }
    // 模型名拼错要响亮：返回空集会变成「多报一句必填」的静默分叉。
    expect(() => defaultedPropertiesOf('NoSuchModel')).toThrow(
      '模型 "NoSuchModel" 没有对应的描述符',
    )
  })

  test('`createWritable: false` 的属性不参与 CREATE 必填（缺键时默认 true）', () => {
    // 契约里缺这个键时属性是**可写**的（Kotlin 默认 `true`）—— 写成 `=== true`
    // 会让缺键变成「不可写」，于是必填校验被整体跳过。
    const property = {
      name: 'x',
      required: true,
      identifier: false,
      createWritable: true,
      updateWritable: true,
      maxLength: null,
      enumValues: [],
      description: null,
    }
    expect(isWritable(property, 'CREATE')).toBe(true)
    expect(isWritable({ ...property, createWritable: false }, 'CREATE')).toBe(false)
    expect(isWritable({ ...property, updateWritable: false }, 'UPDATE')).toBe(false)
  })
})
