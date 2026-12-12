import { describe, expect, test } from 'bun:test'
import {
  explainPointcut,
  matchesPointcut,
  parsePointcut,
  PointcutSyntaxError,
  type AspectMember,
} from '../shared/index.ts'

/**
 * 切入点表达式：语法与本仓坚持的那几条判据。
 *
 * 这一组用例的价值在于「不命中要能解释」：切面失效在生产里没有报错，
 * 只有 `explainPointcut` 能把「为什么没命中」变成一句可读的话。
 */

const member = (patch: Partial<AspectMember> = {}): AspectMember => ({
  className: 'ComponentController',
  name: 'list',
  kind: 'method',
  parameterCount: 1,
  ...patch,
})

const PORT_CONTROLLER = member({ className: 'ComponentController', packageName: '@zjarlin/iot-assembly-ui' })
const PORT_SERVICE = member({ className: 'ComponentCatalogService', name: 'save', packageName: '@zjarlin/iot-assembly-ui' })

describe('切入点：execution', () => {
  test('`* *(..)` 命中一切方法', () => {
    expect(matchesPointcut(parsePointcut('execution(* *(..))'), PORT_CONTROLLER)).toBe(true)
    expect(matchesPointcut(parsePointcut('execution(* *(..))'), PORT_SERVICE)).toBe(true)
  })

  test('类名通配 + 成员名通配', () => {
    const expression = parsePointcut('execution(* *Controller.*(..))')
    expect(matchesPointcut(expression, PORT_CONTROLLER)).toBe(true)
    expect(matchesPointcut(expression, PORT_SERVICE)).toBe(false)
  })

  test('包名用 `:` 分隔，且支持通配', () => {
    expect(matchesPointcut(parsePointcut('execution(* @zjarlin/iot-assembly-ui:*.*(..))'), PORT_CONTROLLER)).toBe(true)
    expect(matchesPointcut(parsePointcut("execution(* @zjarlin/*:*.*(..))"), PORT_SERVICE)).toBe(true)
    expect(matchesPointcut(parsePointcut("execution(* @zjarlin/system-*:*.*(..))"), PORT_SERVICE)).toBe(false)
  })

  test('省掉包名就是任意包', () => {
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(..))'), PORT_CONTROLLER)).toBe(true)
  })

  test('`**` 匹配任意段（含零段），`*` 不跨分隔符', () => {
    expect(matchesPointcut(parsePointcut('execution(* **.list(..))'), PORT_CONTROLLER)).toBe(true)
    expect(matchesPointcut(parsePointcut('execution(* *.*(..))'), PORT_CONTROLLER)).toBe(true)
  })

  test('参数个数的写法：`(..)` 任意、`()` 零参、`(1)` 一个', () => {
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(..))'), member({ parameterCount: 5 }))).toBe(true)
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list())'), member({ parameterCount: 0 }))).toBe(true)
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list())'), member({ parameterCount: 1 }))).toBe(false)
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(1))'), member({ parameterCount: 1 }))).toBe(true)
  })

  test('`(n)` 里的数字**就是个数**：`(2)` 不是「一个占位符」', () => {
    // 回归：早期实现把 `(2)` 当成「一个位置」算出 1，于是 `(2)` 静默命中单参方法。
    // 用例当时只测了 `(1)` —— 两种读法都得 1，所以没抓住。写 README 时拿
    // `execution(* **.save*(2))` 真跑一遍才发现。
    const two = member({ parameterCount: 2 })
    const one = member({ parameterCount: 1 })
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(2))'), two)).toBe(true)
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(2))'), one)).toBe(false)
    // `(*, *)` 与 `(2)` 是同一件事的两种写法。
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(*, *))'), two)).toBe(true)
    // `(5)` 就是五个，不是「一个叫 5 的位置」。
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(5))'), member({ parameterCount: 5 }))).toBe(true)
  })

  test('`args(n)` 同样是个数：`args(2)` 命中两参方法', () => {
    // 同一个 `parameterCountOf`，所以两条入口必须给出同一个答案 ——
    // 分开实现的话，「execution 对一个、args 对另一个」是必然发生的漂移。
    expect(matchesPointcut(parsePointcut('args(2)'), member({ parameterCount: 2 }))).toBe(true)
    expect(matchesPointcut(parsePointcut('args(2)'), member({ parameterCount: 1 }))).toBe(false)
  })

  test('参数个数**未知**时不命中带个数的切点：不猜成 0', () => {
    const unknown = member({ parameterCount: undefined })
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list())'), unknown)).toBe(false)
    expect(matchesPointcut(parsePointcut('execution(* ComponentController.list(..))'), unknown)).toBe(true)
  })

  test('execution 只谈方法：属性访问不命中', () => {
    expect(matchesPointcut(parsePointcut('execution(* *(..))'), member({ kind: 'property' }))).toBe(false)
  })
})

describe('切入点：within / marked / args', () => {
  test('within 只看类名与包名', () => {
    expect(matchesPointcut(parsePointcut('within(ComponentController)'), PORT_CONTROLLER)).toBe(true)
    expect(matchesPointcut(parsePointcut('within(@zjarlin/iot-assembly-ui:ComponentController)'), PORT_CONTROLLER)).toBe(true)
    expect(matchesPointcut(parsePointcut('within(@zjarlin/system-user:ComponentController)'), PORT_CONTROLLER)).toBe(false)
  })

  test('marked 判类上的业务标记（TS 里替代 `within(@Anno *)`）', () => {
    const marked = member({ marks: ['Single', 'Transactional'] })
    expect(matchesPointcut(parsePointcut("marked('Transactional')"), marked)).toBe(true)
    expect(matchesPointcut(parsePointcut("marked('Single', 'Transactional')"), marked)).toBe(true)
    expect(matchesPointcut(parsePointcut("marked('Audited')"), marked)).toBe(false)
  })

  test('args(n) 只认个数', () => {
    expect(matchesPointcut(parsePointcut('args(1)'), member({ parameterCount: 1 }))).toBe(true)
    expect(matchesPointcut(parsePointcut('args(1)'), member({ parameterCount: 2 }))).toBe(false)
    expect(matchesPointcut(parsePointcut('args(..)'), member({ parameterCount: undefined }))).toBe(true)
  })
})

describe('切入点：逻辑组合与优先级', () => {
  test('`!` > `&&` > `||`，与 AspectJ 一致', () => {
    // `a || b && c` 应当读作 `a || (b && c)`。
    const expression = parsePointcut(
      "within(NotFound) || within(ComponentController) && execution(* *Controller.*(..))",
    )
    expect(matchesPointcut(expression, PORT_CONTROLLER)).toBe(true)
  })

  test('括号能改优先级', () => {
    const expression = parsePointcut(
      "(within(NotFound) || within(ComponentController)) && !execution(* *.*(..))",
    )
    expect(matchesPointcut(expression, PORT_CONTROLLER)).toBe(false)
  })

  test('取反', () => {
    expect(matchesPointcut(parsePointcut('!within(ComponentController)'), PORT_CONTROLLER)).toBe(false)
    expect(matchesPointcut(parsePointcut('!within(ComponentCatalogService)'), PORT_CONTROLLER)).toBe(true)
  })
})

describe('切入点：写错就报错，不静默变成「永假」', () => {
  const failures: readonly (readonly [string, RegExp])[] = [
    ['@annotation(Transactional)', /不认识的切入点函数/],
    ['this(ComponentController)', /不认识的切入点函数/],
    ['target(ComponentController)', /不认识的切入点函数/],
    ['bean(componentController)', /不认识的切入点函数/],
    ['execution(* ComponentController.list(..)', /缺少右括号/],
    ['execution(* ComponentController.list(String))', /参数占位符只支持/],
    ['execution(* ComponentController.list(.., 1))', /`\.\.` 只能单独出现/],
    // 混写没有第三种合理解释（`(2, *)` 是三位还是两位？），所以报错而不是猜。
    ['execution(* ComponentController.list(2, *))', /不能把「个数」与 `\*` 占位符混写/],
    ['execution(ComponentController.list(..))', /缺少「类名\.方法名」里的方法名/],
    ["marked()", /至少要一个标记名/],
    ["marked(Transactional)", /必须是带引号的标记名/],
    ['within(ComponentController) trailing', /末尾有多余内容/],
  ]

  for (const [source, expected] of failures) {
    test(`\`${source}\` → ${expected}`, () => {
      expect(() => parsePointcut(source)).toThrow(expected)
    })
  }

  test('报错带原文与位置：表达式写在一个字符串里，指行号没用', () => {
    try {
      parsePointcut('execution(* ComponentController.list(String))')
      throw new Error('期望抛错')
    } catch (error) {
      expect(error).toBeInstanceOf(PointcutSyntaxError)
      const failure = error as PointcutSyntaxError
      expect(failure.source).toBe('execution(* ComponentController.list(String))')
      expect(failure.message).toContain('第')
    }
  })
})

describe('explainPointcut：不命中要能说出为什么', () => {
  test('成员名不匹配时给出一句可读的理由', () => {
    const explanation = explainPointcut(parsePointcut('execution(* *Controller.save*(..))'), PORT_CONTROLLER)
    expect(explanation.matched).toBe(false)
    const execution = explanation.steps.find((step) => step.label.startsWith('execution('))
    expect(execution?.reason).toBe('成员名 list 不匹配 save*')
  })

  test('包名不匹配时说清楚「未声明」与「不匹配」的区别', () => {
    const explanation = explainPointcut(
      parsePointcut('execution(* @zjarlin/system-user:*.*(..))'),
      member({ className: 'AreaController', name: 'tree' }),
    )
    expect(explanation.matched).toBe(false)
    expect(explanation.steps[0]?.reason).toContain('包名 （未声明）')
  })

  test('全部条件成立时说「全部条件成立」', () => {
    const explanation = explainPointcut(parsePointcut('execution(* ComponentController.list(1))'), PORT_CONTROLLER)
    expect(explanation.matched).toBe(true)
    expect(explanation.steps[0]?.reason).toBe('全部条件成立')
  })
})
