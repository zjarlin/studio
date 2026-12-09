/**
 * `compileAssemblyPlan()` 的判据表：Kotlin `DevicePlans.compile()` 的逐条等价物。
 *
 * ## 为什么这一组必须存在
 *
 * 这一层修的不是「某个接口算错了」，而是**三条接口在空装配上给出三个不同答案**：
 *
 * | 端点 | JVM | 本仓修前 |
 * | --- | --- | --- |
 * | `GET /iot/device/assembly/description` | `400 设备尚未配置物模型` | 200 + 空 TD |
 * | `GET /iot/device/assembly/thing/properties/x` | `400 设备尚未配置物模型` | `400 属性 x 不属于当前设备` |
 * | `POST /iot/device/assembly/read` | `400 设备尚未配置物模型` | 200 `[]` |
 *
 * 三个答案里有两个是「成功」，于是没人报 bug —— 只有逐字节对拍才看得见。
 * 所以这里把判据一条条钉住：**删掉这里的任何一条 `require`，对应的 `test` 必须红**。
 *
 * ## 为什么造 `AssemblyView` 而不是跑真 SQL
 *
 * `compileAssemblyPlan()` 是**纯函数**（输入视图、输出计划或异常），它不碰数据库 ——
 * 真正的取数在 `AssemblyViewService` 里，那边另有 PG/sql.js 两组用例。
 * 这里用 `viewOf()` 造最小视图，好处是每条判据都能单独构造出「只差这一项」的输入：
 * 判据之间的顺序（谁先抛）也能精确固定。
 */
import { describe, expect, test } from 'bun:test'
import type {
  ActionBinding,
  AssemblyConfiguration,
  AssemblyView,
  ConnectionConfiguration,
  EventBinding,
  ModelDocument,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import { compileAssemblyPlan, eventDataSchemasOf } from '../service/assembly-plan.ts'

// ------------------------------------------------------------------ 夹具

const CONN = '5001'
const MODEL_DOC = JSON.stringify({
  '@context': 'https://www.w3.org/2022/wot/td/v1.1',
  '@type': 'tm:ThingModel',
  title: '电表',
  properties: {
    // 可读可写
    power: { type: 'number' },
    // 只读：不可写
    energy: { type: 'number', readOnly: true },
    // 只写：不可读
    setpoint: { type: 'number', writeOnly: true },
  },
  actions: { reset: { input: { type: 'null' } } },
  events: { alarm: { data: { type: 'string' } } },
})

const connection = (over: Partial<ConnectionConfiguration> = {}): ConnectionConfiguration => ({
  id: CONN,
  name: '柜 A',
  driverId: 'plc4x:modbus-tcp',
  protocolCode: 'MODBUS_TCP',
  connectionString: 'tcp://10.0.0.9:502',
  timeoutMillis: 5000,
  intervalMillis: 5000,
  enabled: true,
  ...over,
})

/**
 * 点位的可选地址**允许显式 `undefined`**。
 *
 * 本包开了 `exactOptionalPropertyTypes`，所以 `readAddress?: string` 不接受
 * `{ readAddress: undefined }`（TS2379）。而这一组用例恰恰需要造「地址缺席」的行
 * ——「读写地址都为空」「WAIT 步骤引用的属性没有读地址」都要它。于是把地址两位单独
 * 放宽成 `string | undefined`，并在构造函数里**按键条件写入**（缺席而不是 `undefined`），
 * 与 `assembly-view-service.ts` 里那几个 `...(x === null ? {} : { x })` 同一种写法。
 */
type PointOverrides = Partial<Omit<PropertyConfiguration, 'readAddress' | 'writeAddress'>> & {
  key: string
  readAddress?: string | undefined
  writeAddress?: string | undefined
}

const point = (over: PointOverrides): PropertyConfiguration => {
  // **「没写这一位」与「显式写 `undefined`」必须能区分**：
  // - 没写 → 用默认值（读地址 `'0'`，与其它用例的「正常点位」一致）；
  // - 显式 `undefined` → 这一位**缺席**（要测「地址未绑定」的那几条就靠它）。
  // 不区分的话，`point({ key: 'power' })` 会变成「读地址为空」，于是几十条用例
  // 一起撞 `属性尚未绑定协议地址` —— 一条改错、症状看起来像「判据坏了」。
  const hasRead = 'readAddress' in over
  const hasWrite = 'writeAddress' in over
  const { readAddress, writeAddress, ...rest } = over
  return {
    id: `p-${over.key}`,
    connectionId: CONN,
    scale: 1,
    offset: 0,
    quadratic: 0,
    ...rest,
    ...(hasRead ? (readAddress === undefined ? {} : { readAddress }) : { readAddress: '0' }),
    ...(hasWrite ? (writeAddress === undefined ? {} : { writeAddress }) : {}),
  }
}

const action = (over: Partial<ActionBinding> & { key: string }): ActionBinding => ({
  argumentKeys: [],
  steps: [],
  ...over,
})

const event = (over: Partial<EventBinding> & { key: string }): EventBinding => ({
  intervalMillis: 5000,
  ...over,
})

/** 一份**全部判据都通过**的配置；每个用例只覆盖自己关心的那一项。 */
function configuration(over: Partial<AssemblyConfiguration> = {}): AssemblyConfiguration {
  return {
    expectedRevision: '3',
    modelId: 'model-1',
    components: [],
    connections: [connection()],
    properties: [point({ key: 'power' })],
    actions: [],
    events: [],
    enabled: true,
    ...over,
  }
}

function viewOf(over: Partial<AssemblyConfiguration> = {}, models?: ModelDocument[]): AssemblyView {
  return {
    nodeId: '9001',
    owner: { kind: 'DEVICE', id: 'dev-1' },
    revision: '3',
    configuration: configuration(over),
    models: models ?? [{ id: 'model-1', key: 'meter', version: 1, title: '电表', document: MODEL_DOC }],
    interactions: [],
  }
}

/** 只关心「抛的是不是这一句」。业务码一律 400（Kotlin `ValidationException`）。 */
function messageOf(work: () => unknown): string {
  try {
    work()
  } catch (error) {
    return (error as { message?: string }).message ?? ''
  }
  throw new Error('期望抛错，但调用成功了')
}

// ------------------------------------------------------------------ 用例

describe('装配计划：开头的两条整体判据', () => {
  test('nodeId 为空 → 设备标识及配置版本不能为空', () => {
    const view = { ...viewOf(), nodeId: '' }
    expect(messageOf(() => compileAssemblyPlan(view))).toBe('设备标识及配置版本不能为空')
  })

  test('空装配（无本体模型也没组件）→ 设备尚未配置物模型', () => {
    // 这一条就是那三条端点分叉的共同根因：JVM 在这里拦下，本仓修前继续往下走。
    const view = viewOf({ modelId: null, properties: [], connections: [] }, [])
    expect(messageOf(() => compileAssemblyPlan(view))).toBe('设备尚未配置物模型')
  })

  test('只有组件、没有本体模型 → 通过（组件的物模型单独成立）', () => {
    const view = viewOf({
      modelId: null,
      components: [{
        key: 'light', instanceKey: 'i1', title: '三色灯', modelId: 'model-2',
      }],
      properties: [point({ key: 'light.i1.power' })],
    }, [
      { id: 'model-1', key: 'meter', version: 1, title: '电表', document: MODEL_DOC },
      { id: 'model-2', key: 'light', version: 1, title: '三色灯', document: MODEL_DOC },
    ])
    expect(() => compileAssemblyPlan(view)).not.toThrow()
  })
})

describe('装配计划：私有能力（不进模型库的那三段）', () => {
  const PRIVATE = JSON.stringify({
    properties: { pressure: { type: 'number' } },
    actions: { purge: { input: { type: 'null' } } },
  })

  test('只有私有能力、没有本体模型 → 通过（不再报「设备尚未配置物模型」）', () => {
    // 空装配那条判据的第三个分支：私有能力也算「配置了物模型」。漏了它，
    // 一台只定义了私有属性的设备在装配页上会被判成空装配，连点位都保存不了。
    const view = viewOf({
      modelId: null,
      privateModel: PRIVATE,
      properties: [point({ key: 'pressure' })],
      actions: [action({ key: 'purge', steps: [{ kind: 'DELAY', timeoutMillis: 1000, delayMillis: 10 }] })],
    }, [])
    expect(() => compileAssemblyPlan(view)).not.toThrow()
  })

  test('私有能力全空（三段都没有键）→ 仍然算空装配', () => {
    // `serializeSections` 存 NULL 的等价物：`{}` / `null` / 空文本都不该让空装配蒙混过关。
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      modelId: null, properties: [], connections: [], privateModel: '{}',
    }, [])))).toBe('设备尚未配置物模型')
  })

  test('私有能力与本体模型同名 → 组合后的能力标识冲突', () => {
    // 同名不静默覆盖：覆盖之后页面只会显示一份，另一份仍在模型库里，
    // 用户会以为「私有属性生效了」而实际跑的是本体那一份。
    const view = viewOf({
      modelId: 'model-1',
      privateModel: JSON.stringify({ properties: { power: { type: 'number' } } }),
      properties: [point({ key: 'power' })],
    })
    expect(messageOf(() => compileAssemblyPlan(view))).toBe('组合后的能力标识冲突')
  })

  test('私有能力与本体跨段同名 → 合法（属性与事件本就住在不同对象）', () => {
    const view = viewOf({
      modelId: 'model-1',
      privateModel: JSON.stringify({ properties: { alarm: { type: 'number' } } }),
      properties: [point({ key: 'power' })],
    })
    expect(() => compileAssemblyPlan(view)).not.toThrow()
  })
})

describe('装配计划：组合规则（ThingModels.compose 的三条 require）', () => {
  test('组件键形状不合法 → 组件键格式不合法', () => {
    const view = viewOf({
      components: [{ key: '1bad', instanceKey: 'i1', title: 'x', modelId: 'model-1' }],
    })
    expect(messageOf(() => compileAssemblyPlan(view))).toBe('组件键格式不合法')
  })

  test('组件实例键形状不合法 → 组件实例键格式不合法', () => {
    const view = viewOf({
      components: [{ key: 'ok', instanceKey: 'has space', title: 'x', modelId: 'model-1' }],
    })
    expect(messageOf(() => compileAssemblyPlan(view))).toBe('组件实例键格式不合法')
  })

  test('两个组件实例前缀相同 → 组件实例键不能重复', () => {
    const view = viewOf({
      components: [
        { key: 'light', instanceKey: 'i1', title: 'a', modelId: 'model-1' },
        { key: 'light', instanceKey: 'i1', title: 'b', modelId: 'model-1' },
      ],
    })
    expect(messageOf(() => compileAssemblyPlan(view))).toBe('组件实例键不能重复')
  })

  test('组件前缀把本体键遮成同一个 → 组合后的能力标识冲突', () => {
    // 本体文档里已有一个 `light.i1.power`；组件 `light.i1` 的文档里也有 `power`，
    // 加前缀后两者同键。**必须用两份文档**：同一份文档时前缀会叠成
    // `light.i1.light.i1.power`，撞不上 —— 那样写这条用例永远是绿的。
    const coreDoc = JSON.stringify({
      '@type': 'tm:ThingModel',
      properties: { 'light.i1.power': { type: 'number' } },
    })
    const componentDoc = JSON.stringify({
      '@type': 'tm:ThingModel',
      properties: { power: { type: 'number' } },
    })
    const view = viewOf({
      components: [{ key: 'light', instanceKey: 'i1', title: 'a', modelId: 'model-2' }],
      properties: [point({ key: 'light.i1.power' })],
    }, [
      { id: 'model-1', key: 'k1', version: 1, title: 't1', document: coreDoc },
      { id: 'model-2', key: 'k2', version: 1, title: 't2', document: componentDoc },
    ])
    expect(messageOf(() => compileAssemblyPlan(view))).toBe('组合后的能力标识冲突')
  })
})

describe('装配计划：五组唯一性', () => {
  test('连接 id 重复 / 为空 → 连接标识不能为空或重复', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      connections: [connection(), connection()],
    })))).toBe('连接标识不能为空或重复')
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      connections: [connection({ id: '' })],
    })))).toBe('连接标识不能为空或重复')
  })

  test('属性键重复 → 属性绑定不能为空或重复', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'power' }), point({ key: 'power' })],
    })))).toBe('属性绑定不能为空或重复')
  })

  test('属性实例 id 重复 → 属性实例标识不能为空或重复', () => {
    // 两个不同键、同一个 id：键唯一性挡不住它。
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [
        { ...point({ key: 'power' }), id: 'same' },
        { ...point({ key: 'energy' }), id: 'same' },
      ],
    })))).toBe('属性实例标识不能为空或重复')
  })

  test('动作键重复 → 动作绑定不能为空或重复', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset', methodAddress: 'm1', connectionId: CONN, objectAddress: 'o1' }),
        action({ key: 'reset', methodAddress: 'm1', connectionId: CONN, objectAddress: 'o1' })],
    })))).toBe('动作绑定不能为空或重复')
  })

  test('事件键重复 → 事件绑定不能为空或重复', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      events: [event({ key: 'alarm', subscription: { address: 'a', fields: [] } }),
        event({ key: 'alarm', subscription: { address: 'a', fields: [] } })],
    })))).toBe('事件绑定不能为空或重复')
  })
})

describe('装配计划：点位', () => {
  test('能力清单里没有这个键 → 属性不存在', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'nope' })],
    })))).toBe('属性不存在：nope')
  })

  test('连接的 id 不在装配里 → 属性连接不存在', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'power', connectionId: 'ghost' })],
    })))).toBe('属性连接不存在：power')
  })

  test('读写地址都为空 → 属性尚未绑定协议地址', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'power', readAddress: undefined, writeAddress: undefined })],
    })))).toBe('属性尚未绑定协议地址：power')
  })

  test('只读能力却给了写地址 → 属性只读', () => {
    // `energy` 在模型文档里是 `readOnly: true`。
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'energy', readAddress: '1', writeAddress: '2' })],
    })))).toBe('属性只读：energy')
  })

  test('只写能力却给了读地址 → 属性不可读', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'setpoint', readAddress: '1', writeAddress: '2' })],
    })))).toBe('属性不可读：setpoint')
  })

  test('scale / offset / quadratic 非有限 → 点位二次项、倍率和偏移必须是有限数值', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'power', scale: Number.NaN })],
    })))).toBe('点位二次项、倍率和偏移必须是有限数值')
  })

  test('可写点位带二次项 → 可写属性暂不支持二次项补偿', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'power', readAddress: '1', writeAddress: '2', quadratic: 0.5 })],
    })))).toBe('可写属性暂不支持二次项补偿')
  })

  test('可写点位倍率为零 → 可写属性倍率不能为零', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'power', readAddress: '1', writeAddress: '2', scale: 0 })],
    })))).toBe('可写属性倍率不能为零')
  })
})

describe('装配计划：动作与事件', () => {
  test('动作不在能力清单 → 动作不存在', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'nope', steps: [{ kind: 'DELAY', timeoutMillis: 1000, delayMillis: 10 }] })],
    })))).toBe('动作不存在：nope')
  })

  test('既有原生方法又有步骤 → 动作必须选择原生方法或步骤编排', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({
        key: 'reset',
        methodAddress: 'm1', connectionId: CONN, objectAddress: 'o1',
        steps: [{ kind: 'DELAY', timeoutMillis: 1000, delayMillis: 10 }],
      })],
    })))).toBe('动作必须选择原生方法或步骤编排')
  })

  test('既无方法又无步骤 → 同一句（两个方向都要判）', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset' })],
    })))).toBe('动作必须选择原生方法或步骤编排')
  })

  test('原生方法缺连接或对象地址 → 原生动作需要连接及对象地址', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset', methodAddress: 'm1', connectionId: 'ghost', objectAddress: 'o1' })],
    })))).toBe('原生动作需要连接及对象地址')
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset', methodAddress: 'm1', connectionId: CONN, objectAddress: '' })],
    })))).toBe('原生动作需要连接及对象地址')
  })

  test('步骤超过 100 项 → 动作步骤不能超过 100 项', () => {
    const steps = Array.from({ length: 101 }, () => ({ kind: 'DELAY' as const, timeoutMillis: 1000, delayMillis: 0 }))
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset', steps })],
    })))).toBe('动作步骤不能超过 100 项')
  })

  test('步骤时间越界 → 动作步骤时间不合法', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset', steps: [{ kind: 'DELAY', timeoutMillis: 99, delayMillis: 0 }] })],
    })))).toBe('动作步骤时间不合法')
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset', steps: [{ kind: 'DELAY', timeoutMillis: 1000, delayMillis: 60_001 }] })],
    })))).toBe('动作步骤时间不合法')
  })

  test('WRITE 步骤引用了未绑定的属性 → 动作引用的属性尚未绑定', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      actions: [action({ key: 'reset', steps: [{ kind: 'WRITE', propertyKey: 'ghost', timeoutMillis: 1000, delayMillis: 0 }] })],
    })))).toBe('动作引用的属性尚未绑定：ghost')
  })

  test('WRITE 步骤引用的属性没有写地址 → 动作引用的属性不支持指定操作', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'energy', readAddress: '1' })],
      actions: [action({ key: 'reset', steps: [{ kind: 'WRITE', propertyKey: 'energy', timeoutMillis: 1000, delayMillis: 0 }] })],
    })))).toBe('动作引用的属性不支持指定操作')
  })

  test('WAIT 步骤引用的属性没有读地址 → 同一句（读侧判据）', () => {
    // `readAddress` 必须显式缺席：`point()` 的默认值带 `'0'`，留着它点位那一段会先抛
    // 「属性不可读：setpoint」（`setpoint` 是 writeOnly），这条用例就测不到 WAIT 分支。
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'setpoint', readAddress: undefined, writeAddress: '2' })],
      actions: [action({ key: 'reset', steps: [{ kind: 'WAIT', propertyKey: 'setpoint', timeoutMillis: 1000, delayMillis: 0 }] })],
    })))).toBe('动作引用的属性不支持指定操作')
  })

  test('事件不在能力清单 → 事件不存在', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      events: [event({ key: 'nope', subscription: { address: 'a', fields: [] } })],
    })))).toBe('事件不存在：nope')
  })

  test('订阅与条件同时给 / 同时不给 → 事件必须选择原生订阅或触发条件', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      events: [event({
        key: 'alarm',
        subscription: { address: 'a', fields: [] },
        condition: { propertyKey: 'power', operator: '>', value: 1 },
      })],
    })))).toBe('事件必须选择原生订阅或触发条件')
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      events: [event({ key: 'alarm' })],
    })))).toBe('事件必须选择原生订阅或触发条件')
  })

  test('观察周期越界 → 事件观察周期不合法', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      events: [event({ key: 'alarm', subscription: { address: 'a', fields: [] }, intervalMillis: 99 })],
    })))).toBe('事件观察周期不合法')
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      events: [event({ key: 'alarm', subscription: { address: 'a', fields: [] }, intervalMillis: 86_400_001 })],
    })))).toBe('事件观察周期不合法')
  })

  test('订阅事件的连接不在装配里 → 事件连接不存在', () => {
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      events: [event({ key: 'alarm', connectionId: 'ghost', subscription: { address: 'a', fields: [] } })],
    })))).toBe('事件连接不存在')
  })

  test('条件引用的属性没有读地址 → 条件引用的属性不可读', () => {
    // 同 WAIT 那条：`readAddress` 要显式缺席，否则先撞点位那一段。
    expect(messageOf(() => compileAssemblyPlan(viewOf({
      properties: [point({ key: 'setpoint', readAddress: undefined, writeAddress: '2' })],
      events: [event({ key: 'alarm', condition: { propertyKey: 'setpoint', operator: '>', value: 1 } })],
    })))).toBe('条件引用的属性不可读')
  })
})

describe('装配计划：一份自洽的配置全绿', () => {
  test('本体 + 组件 + 点位 + 步骤动作 + 订阅事件：一份自洽配置全绿', () => {
    const componentDoc = JSON.stringify({
      '@type': 'tm:ThingModel',
      properties: { heartbeat: { type: 'integer' } },
    })
    const view = viewOf({
      components: [{ key: 'light', instanceKey: 'i1', title: '三色灯', modelId: 'model-2' }],
      properties: [
        point({ key: 'power', readAddress: '0', writeAddress: '1' }),
        point({ key: 'energy' }),
        point({ key: 'light.i1.heartbeat' }),
      ],
      // 一条动作只能二选一（原生方法 **或** 步骤编排），所以这里只能各留一个：
      // 两种形态都是合法配置，只是不同实例上。
      actions: [action({
        key: 'reset',
        steps: [{ kind: 'WRITE', propertyKey: 'power', value: 1, timeoutMillis: 1000, delayMillis: 0 }],
      })],
      // 事件同理：订阅与条件互斥。
      events: [event({ key: 'alarm', connectionId: CONN, subscription: { address: 'a', fields: ['x'] } })],
    }, [
      { id: 'model-1', key: 'meter', version: 1, title: '电表', document: MODEL_DOC },
      { id: 'model-2', key: 'light', version: 1, title: '三色灯', document: componentDoc },
    ])
    const plan = compileAssemblyPlan(view)
    expect(plan.interactions.map((item) => `${item.kind}:${item.key}`)).toEqual([
      'PROPERTY:power',
      'PROPERTY:energy',
      'PROPERTY:setpoint',
      'ACTION:reset',
      'EVENT:alarm',
      'PROPERTY:light.i1.heartbeat',
    ])
    // 可读 / 可写的判据来自模型文档，不是来自绑定。
    expect(plan.interactions.find((item) => item.key === 'power')).toMatchObject({ readable: true, writable: true })
    expect(plan.interactions.find((item) => item.key === 'energy')).toMatchObject({ readable: true, writable: false })
    expect(plan.interactions.find((item) => item.key === 'setpoint')).toMatchObject({ readable: false, writable: true })
  })
})

describe('事件 data schema 组合（采集 worker 的校验输入）', () => {
  const SCHEMA = { type: 'object', required: ['code'], properties: { code: { type: 'string' } } }

  test('本体事件只取 events.<key>.data，不带标题等外层字段', () => {
    const doc = JSON.stringify({
      title: '电表',
      events: {
        alarm: { title: '报警', data: SCHEMA },
        bare: { title: '无数据定义' },
      },
    })
    const schemas = eventDataSchemasOf(viewOf({ modelId: 'model-1' }, [
      { id: 'model-1', key: 'meter', version: 1, title: '电表', document: doc },
    ]))
    expect([...schemas.keys()]).toEqual(['alarm'])
    expect(JSON.parse(schemas.get('alarm')!)).toEqual(SCHEMA)
  })

  test('组件事件带组件键前缀，私有事件保持无前缀', () => {
    const coreDoc = JSON.stringify({ title: '电表', events: { alarm: { data: SCHEMA } } })
    const componentDoc = JSON.stringify({ title: '灯', events: { fault: { data: { type: 'string' } } } })
    const view = viewOf({
      components: [{ key: 'light', instanceKey: 'i1', title: '灯', modelId: 'model-2' }],
      privateModel: JSON.stringify({ events: { local: { data: { type: 'number' } } } }),
    }, [
      { id: 'model-1', key: 'meter', version: 1, title: '电表', document: coreDoc },
      { id: 'model-2', key: 'light', version: 1, title: '灯', document: componentDoc },
    ])
    const schemas = eventDataSchemasOf(view)
    expect([...schemas.keys()].sort()).toEqual(['alarm', 'light.i1.fault', 'local'])
    expect(JSON.parse(schemas.get('light.i1.fault')!)).toEqual({ type: 'string' })
  })

  test('data 不是对象的事件不进表；组合冲突仍然抛错', () => {
    const doc = JSON.stringify({
      events: { bad: { data: 'text' }, list: { data: [] }, ok: { data: SCHEMA } },
    })
    const schemas = eventDataSchemasOf(viewOf({ modelId: 'model-1' }, [
      { id: 'model-1', key: 'meter', version: 1, title: '电表', document: doc },
    ]))
    expect([...schemas.keys()]).toEqual(['ok'])

    const conflict = viewOf({
      modelId: 'model-1',
      privateModel: JSON.stringify({ events: { alarm: { data: SCHEMA } } }),
    }, [
      { id: 'model-1', key: 'meter', version: 1, title: '电表', document: JSON.stringify({ events: { alarm: { data: SCHEMA } } }) },
    ])
    expect(messageOf(() => eventDataSchemasOf(conflict))).toBe('组合后的能力标识冲突')
  })

  test('原始模型里的 19 位边界保留原文，不因 PlanInteraction 序列化丢精度', () => {
    const schema = '{"type":"object","properties":{"messageId":{"type":"integer","maximum":9223372036854775806}}}'
    const doc = '{"title":"电表","events":{"alarm":{"data":' + schema + '}}}'
    const schemas = eventDataSchemasOf(viewOf({ modelId: 'model-1' }, [
      { id: 'model-1', key: 'meter', version: 1, title: '电表', document: doc },
    ]))
    expect(schemas.get('alarm')).toBe(schema)
    expect(schemas.get('alarm')).not.toContain('9223372036854776000')
  })

  test('没有模型文档时不抛错，返回空表', () => {
    expect([...eventDataSchemasOf(viewOf({ modelId: null, properties: [], connections: [] }, [])).keys()]).toEqual([])
  })
})
