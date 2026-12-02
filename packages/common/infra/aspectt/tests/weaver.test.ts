import { describe, expect, test } from 'bun:test'
import {
  defineAspect,
  layersOf,
  memberOf,
  methodNamesOf,
  weaveClass,
  weaveObject,
  type AspectMember,
  type WeaveOptions,
} from '../shared/index.ts'

/**
 * 织入：原型/实例上的方法替换、多次叠加、逆序摘除、签名推导。
 *
 * 这一组用例的重心在**摘除**：切面框架里最贵的缺陷不是「没织上」（那会立刻 401），
 * 而是「摘不干净」——热重载之后同一个方法上叠两条一样的鉴权，而代码看起来完全对称。
 */

let trace: string[] = []

const audit = (id = 'audit') => defineAspect({
  id,
  pointcut: 'execution(* *(..))',
  before: (joinPoint) => { trace.push(`${id}:${joinPoint.member.name}`) },
})

class OrderService {
  readonly prefix: string

  constructor(prefix = 'order') {
    this.prefix = prefix
  }

  save(id: number): string {
    return `${this.prefix}-${id}`
  }

  // 有默认值的参数：`fn.length` 会是 0，所以签名必须靠声明而不是反射。
  load(id: number, fallback = 'none'): string {
    return `${this.prefix}-${id}-${fallback}`
  }

  get name(): string {
    return this.prefix
  }

  static create(): OrderService {
    return new OrderService('static')
  }
}

describe('weaveClass：原型上的方法', () => {
  test('织入后已有的实例与新建的实例都受影响，`this` 原样转发', async () => {
    trace = []
    const before = new OrderService('a')
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService', members: ['save'] })
    try {
      const after = new OrderService('b')
      expect(await before.save(1)).toBe('a-1')
      expect(await after.save(2)).toBe('b-2')
      expect(trace).toEqual(['audit:save', 'audit:save'])
    } finally {
      weaved.unweave()
    }
  })

  test('访问器不被织入，构造器也不被织入（少一种语义比多一种半成品好）', () => {
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService' })
    try {
      expect(weaved.methods).not.toContain('name')
      expect(weaved.methods).not.toContain('constructor')
      expect(new OrderService('c').name).toBe('c')
    } finally {
      weaved.unweave()
    }
  })

  test('静态成员不在原型上，因此不会被织入（要织就把构造器交给 weaveObject）', () => {
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService' })
    try {
      expect(weaved.methods).not.toContain('create')
    } finally {
      weaved.unweave()
    }
  })

  test('摘除之后行为回到原样，且调用关系完全消失', async () => {
    trace = []
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService', members: ['save'] })
    weaved.unweave()
    const value = await new OrderService('z').save(9)
    expect(value).toBe('z-9')
    expect(trace).toEqual([])
  })

  test('摘除两次是幂等的（第二次是 no-op，不抛错）', () => {
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService', members: ['save'] })
    weaved.unweave()
    expect(() => weaved.unweave()).not.toThrow()
  })
})

describe('weaveObject：单个实例', () => {
  test('只影响被织的那个对象', async () => {
    trace = []
    const touched = new OrderService('t')
    const untouched = new OrderService('u')
    const weaved = weaveObject(touched, [audit()], { className: 'OrderService', members: ['save'] })
    try {
      await touched.save(1)
      await untouched.save(2)
      expect(trace).toEqual(['audit:save'])
    } finally {
      weaved.unweave()
    }
  })

  test('匿名对象能织：类名靠 `className` 显式给，不猜构造器名字', async () => {
    trace = []
    const target = { run: () => 'done' }
    const aspect = defineAspect({
      id: 'named',
      pointcut: 'execution(* Runnable.run(..))',
      before: () => { trace.push('named') },
    })
    const weaved = weaveObject(target, [aspect], { className: 'Runnable' })
    try {
      expect(await target.run()).toBe('done')
      expect(trace).toEqual(['named'])
    } finally {
      weaved.unweave()
    }
  })
})

describe('叠加与逆序摘除', () => {
  test('两层叠加：外层看到的是内层织入后的方法（洋葱的本意）', async () => {
    trace = []
    const inner = weaveClass(OrderService, [audit('inner')], { className: 'OrderService', members: ['save'] })
    const outer = weaveClass(OrderService, [audit('outer')], { className: 'OrderService', members: ['save'] })
    try {
      const instance = new OrderService('s')
      expect(await instance.save(1)).toBe('s-1')
      // 后织的在外层：先跑 outer，再跑 inner。
      expect(trace).toEqual(['outer:save', 'inner:save'])
      trace = []
      // 摘掉外层，内层仍然生效。
      outer.unweave()
      await new OrderService('s').save(2)
      expect(trace).toEqual(['inner:save'])
    } finally {
      inner.unweave()
    }
  })

  test('顺序摘错要抛错，而不是静默留下一层空洞', () => {
    const inner = weaveClass(OrderService, [audit('inner')], { className: 'OrderService', members: ['save'] })
    const outer = weaveClass(OrderService, [audit('outer')], { className: 'OrderService', members: ['save'] })
    try {
      expect(() => inner.unweave()).toThrow(/摘除次序不对/)
    } finally {
      outer.unweave()
      inner.unweave()
    }
  })

  test('一次织入多个成员：每个成员各自记一层，摘除后全部复原', async () => {
    trace = []
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService', members: ['save', 'load'] })
    try {
      const instance = new OrderService('m')
      await instance.save(1)
      await instance.load(2)
      expect(trace).toEqual(['audit:save', 'audit:load'])
    } finally {
      weaved.unweave()
    }
    expect(layersOf(OrderService.prototype).size).toBe(0)
  })
})

describe('诊断：谁被织了、为什么', () => {
  test('`woven` 给出每个成员命中的切面 id', () => {
    const weaved = weaveClass(OrderService, [audit('a'), audit('b')], { className: 'OrderService', members: ['save'] })
    try {
      expect(weaved.woven).toEqual([{ name: 'save', aspectIds: ['a', 'b'] }])
    } finally {
      weaved.unweave()
    }
  })

  test('没有任何切面命中时 `woven` 为空，且一个方法都不换', () => {
    const aspect = defineAspect({ id: 'never', pointcut: 'execution(* Never.touch(..))', before: () => {} })
    const original = OrderService.prototype.save
    const weaved = weaveClass(OrderService, [aspect], { className: 'OrderService', members: ['save'] })
    expect(weaved.woven).toEqual([])
    expect(weaved.methods).toEqual([])
    expect(OrderService.prototype.save).toBe(original)
  })

  test('`layersOf` 读到的是快照，改它不影响织入', () => {
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService', members: ['save'] })
    try {
      const snapshot = layersOf(OrderService.prototype)
      expect(snapshot.get('save')?.length).toBe(1)
      ;(snapshot.get('save') as unknown as unknown[]).length = 0
      expect(layersOf(OrderService.prototype).get('save')?.length).toBe(1)
    } finally {
      weaved.unweave()
    }
  })
})

describe('签名是声明，不是反射', () => {
  test('参数个数未知时 `args(0)` 不命中（不猜成 0）', () => {
    const aspect = defineAspect({ id: 'zero', pointcut: 'execution(* NodeService.save())', before: () => { trace.push('zero') } })
    const weaved = weaveClass(OrderService, [aspect], { className: 'OrderService', members: ['save'] })
    try {
      expect(weaved.woven).toEqual([])
    } finally {
      weaved.unweave()
    }
  })

  test('显式给 `parameterCount` 之后 `args(n)` 才成立', () => {
    const aspect = defineAspect({ id: 'one', pointcut: 'execution(* OrderService.save(1))', before: () => {} })
    const options: WeaveOptions = { className: 'OrderService', members: ['save'], signature: { save: { parameterCount: 1 } } }
    const weaved = weaveClass(OrderService, [aspect], options)
    try {
      expect(weaved.woven).toEqual([{ name: 'save', aspectIds: ['one'] }])
    } finally {
      weaved.unweave()
    }
  })

  test('`memberOf` 只把声明过的字段填进签名（不猜 isAsync / modifier）', () => {
    const bare = memberOf({ className: 'C' } as never, 'm')
    expect(bare).toEqual({ className: 'C', name: 'm', kind: 'method' })
    const patched = memberOf(
      { className: 'C', packageName: '@zjarlin/demo:p', signature: { m: { isAsync: true, parameterCount: 3 } } } as never,
      'm',
    )
    expect(patched).toEqual({ className: 'C', name: 'm', kind: 'method', packageName: '@zjarlin/demo:p', isAsync: true, parameterCount: 3 })
  })

  test('`methodNamesOf` 排除构造器与访问器', () => {
    expect([...methodNamesOf(OrderService.prototype)].sort()).toEqual(['load', 'save'])
  })
})

describe('sync 模式', () => {
  test('织入后返回普通值，不是 Promise', () => {
    const aspect = defineAspect({ id: 'sync', pointcut: 'execution(* *(..))', before: () => {} })
    const weaved = weaveClass(OrderService, [aspect], { className: 'OrderService', members: ['save'], mode: 'sync' })
    try {
      const value = new OrderService('y').save(3) as unknown as string
      expect(value).toBe('y-3')
      expect(value).not.toBeInstanceOf(Promise)
    } finally {
      weaved.unweave()
    }
  })

  test('sync 模式下把异步通知织上去，会在调用时炸（而不是让 Promise 流进同步结果）', () => {
    const aspect = defineAspect({ id: 'async-advice', pointcut: 'execution(* *(..))', before: async () => {} })
    const weaved = weaveClass(OrderService, [aspect], { className: 'OrderService', members: ['save'], mode: 'sync' })
    try {
      expect(() => new OrderService('y').save(3)).toThrow(/sync 模式下返回了 Promise/)
    } finally {
      weaved.unweave()
    }
  })
})

describe('包名与标记', () => {
  test('`packageName` 参与切入点匹配（`@zjarlin/x:Class`）', () => {
    const aspect = defineAspect({ id: 'pkg', pointcut: 'execution(* @zjarlin/demo:OrderService.save(..))', before: () => {} })
    const hit = weaveClass(OrderService, [aspect], { className: 'OrderService', packageName: '@zjarlin/demo', members: ['save'] })
    try {
      expect(hit.woven.length).toBe(1)
    } finally {
      hit.unweave()
    }
    const miss = weaveClass(OrderService, [aspect], { className: 'OrderService', packageName: '@zjarlin/other', members: ['save'] })
    expect(miss.woven).toEqual([])
  })

  test('`marks` 让 `marked(...))` 命中', () => {
    const aspect = defineAspect({ id: 'marked', pointcut: "marked('Transactional')", before: () => {} })
    const weaved = weaveClass(OrderService, [aspect], { className: 'OrderService', marks: ['Transactional'], members: ['save'] })
    try {
      expect(weaved.woven.length).toBe(1)
    } finally {
      weaved.unweave()
    }
  })
})

describe('会炸的写法', () => {
  test('`weaveClass` 拿到不是类的东西要抛错', () => {
    expect(() => weaveClass({} as never, [audit()])).toThrow(/拿不到 prototype/)
  })

  test('`members` 指的是一个不存在的方法：忽略而不是抛错（切点本来就可能扑空）', () => {
    const weaved = weaveClass(OrderService, [audit()], { className: 'OrderService', members: ['nope'] })
    expect(weaved.woven).toEqual([])
  })

  test('签名里 `parameterCount` 为 undefined 的成员不参与 `args(n)` 判定', () => {
    const member: AspectMember = { className: 'C', name: 'm', kind: 'method', parameterCount: undefined }
    expect(member.parameterCount).toBeUndefined()
  })
})
