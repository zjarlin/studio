/**
 * `/system/oauth2-token` 的**路由层**判据：两件事。
 *
 * | 组 | 守什么 |
 * | --- | --- |
 * | 入参见 `requiredIntOf` / `requiredTokenOf` / `requiredTokensOf` | 三档失败文案逐字对 JVM |
 * | 路由表 | 三条端点**在**，其余十六条 CRUD 端点**不在** |
 *
 * 文案是**用户可见的契约**：`请求参数 pageNo 不能为空` 与 `请求参数 pageNo 格式错误`
 * 在前端是两条不同提示，合并成一个「参数错误」会让运维分不清「没填」与「填错」。
 * 所以这两档逐格验，而不是只验「会抛」。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http/shared'
// 从**控制器模块**直接 import，不从包入口：那三个函数在 `backend/index.ts` 里
// **故意不导出** —— 它们的作用域是这一个控制器，导出去会让别的包以为这是公共判据。
import {
  requiredIntOf,
  requiredTokenOf,
  requiredTokensOf,
  TokenController,
} from '../backend/controller/token-controller.ts'
import { TokenReadService } from '../backend/service/token-read.ts'

/** 把 `?a=1&a=2` 写成 `URLSearchParams`，省掉每个用例手拼 URL 的噪声。 */
function queryOf(pairs: readonly (readonly [string, string])[]): URLSearchParams {
  const query = new URLSearchParams()
  for (const [name, value] of pairs) query.append(name, value)
  return query
}

/** 抓 `platformError` 的形状（kind + 文案），与适配器判据一致。 */
function failureOf(fn: () => unknown): { kind: string; message: string } {
  try {
    fn()
  } catch (error: unknown) {
    const shaped = error as { kind?: unknown; message?: unknown }
    return { kind: String(shaped.kind ?? ''), message: String(shaped.message ?? '') }
  }
  throw new Error('期望抛错，但调用成功了')
}

describe('requiredIntOf：必填的 int32，三档文案', () => {
  /**
   * 正常路径：`?pageNo=3` → `3`。
   *
   * 这一条看着理所当然，但它是下面五条失败用例的对照组：没有它，
   * 「任何输入都抛错」的实现也能让它们全绿。
   */
  test('正常值原样返回', () => {
    expect(requiredIntOf(queryOf([['pageNo', '3']]), 'pageNo')).toBe(3)
    expect(requiredIntOf(queryOf([['pageNo', '0']]), 'pageNo')).toBe(0)
    expect(requiredIntOf(queryOf([['pageNo', '-1']]), 'pageNo')).toBe(-1)
    // int32 的两端都在：`2147483647` 合法，`2147483648` 越界（见下一条）。
    expect(requiredIntOf(queryOf([['pageNo', '2147483647']]), 'pageNo')).toBe(2147483647)
    expect(requiredIntOf(queryOf([['pageNo', '-2147483648']]), 'pageNo')).toBe(-2147483648)
  })

  /**
   * **缺键** → `请求参数 pageNo 不能为空`。
   *
   * 这是本控制器与通用 CRUD 的第一条差别：那边缺 `pageNo` 回默认值 1，
   * 这边是 400。实测（`:48099`）：`?pageSize=10` 单独给 → 400
   * `请求参数 pageNo 不能为空`。
   */
  test('缺键 → 不能为空', () => {
    expect(failureOf(() => requiredIntOf(queryOf([['pageSize', '10']]), 'pageNo')))
      .toEqual({ kind: 'validation', message: '请求参数 pageNo 不能为空' })
  })

  /**
   * **空串 / 空格 / 非数字 / 小数 / 越 int32** → `请求参数 pageNo 格式错误`。
   *
   * 五档逐格实测过（`:48099`）。注意空串与缺键是**两条不同文案**：Ktor 对
   * `?pageNo=` 给出 `""`（不是「没给」），`toInt()` 在它上面抛格式错。
   */
  test('空串 / 空格 / 非数字 / 小数 / 越界 → 格式错误', () => {
    for (const value of ['', ' ', 'abc', '1.0', '1e2', '2147483648', '-2147483649', ' 1', '1 ']) {
      expect(failureOf(() => requiredIntOf(queryOf([['pageNo', value]]), 'pageNo')))
        .toEqual({ kind: 'validation', message: '请求参数 pageNo 格式错误' })
    }
  })

  /**
   * **重复键** → `请求参数 pageNo 格式错误`。
   *
   * `?pageNo=1&pageNo=2` 在 Ktor 上是 `ParameterConversionException`（委托参数
   * 只接受单值），翻成「格式错误」而不是「不能为空」。这一条由
   * `legacySingleParameter` 给，本函数只是把它的抛错透出去。
   */
  test('重复键 → 格式错误', () => {
    expect(failureOf(() => requiredIntOf(queryOf([['pageNo', '1'], ['pageNo', '2']]), 'pageNo')))
      .toEqual({ kind: 'validation', message: '请求参数 pageNo 格式错误' })
  })

  /**
   * 文案里的参数名来自**调用点给的名字**，不是写死的。
   *
   * `requiredIntOf(query, 'pageSize')` 报的必须是 `pageSize` —— 写死成 `pageNo`
   * 的症状是「缺 pageSize 时提示去填 pageNo」，而那正好把用户引到错的地方。
   */
  test('文案带调用点给的名字', () => {
    expect(failureOf(() => requiredIntOf(queryOf([]), 'pageSize')).message)
      .toBe('请求参数 pageSize 不能为空')
    expect(failureOf(() => requiredIntOf(queryOf([['pageSize', 'x']]), 'pageSize')).message)
      .toBe('请求参数 pageSize 格式错误')
  })
})

describe('requiredTokenOf：必填，过 trim 判空', () => {
  /**
   * 正常值原样返回；**前后空格被 trim 掉**。
   *
   * 实测（`:48099`）：`?accessToken=%20zz-a` 能删掉 `zz-a` —— 说明 JVM 是
   * trim 完再去比，而不是带空格去比。所以这里断言 `'  zz-a  '` → `'zz-a'`。
   */
  test('正常值返回，前后空格 trim 掉', () => {
    expect(requiredTokenOf(queryOf([['accessToken', 'tok']]), 'accessToken')).toBe('tok')
    expect(requiredTokenOf(queryOf([['accessToken', '  zz-a  ']]), 'accessToken')).toBe('zz-a')
  })

  /**
   * **缺键** → `请求参数 accessToken 不能为空`（框架的缺参文案）。
   */
  test('缺键 → 请求参数 accessToken 不能为空', () => {
    expect(failureOf(() => requiredTokenOf(queryOf([]), 'accessToken')))
      .toEqual({ kind: 'validation', message: '请求参数 accessToken 不能为空' })
  })

  /**
   * **空串 / 纯空格** → `访问令牌不能为空`（业务校验文案，不是框架那句）。
   *
   * 两句话不同是照抄：JVM 先过委托参数的缺参判据，拿到空串之后再过一遍
   * `require(accessToken.isNotBlank())`。合并成一句会丢掉「填了个空格」这个提示。
   */
  test('空串与纯空格 → 访问令牌不能为空', () => {
    for (const value of ['', ' ', '   ', '\t']) {
      expect(failureOf(() => requiredTokenOf(queryOf([['accessToken', value]]), 'accessToken')))
        .toEqual({ kind: 'validation', message: '访问令牌不能为空' })
    }
  })

  /**
   * **重复键** → `请求参数 accessToken 格式错误`（不是「不能为空」）。
   *
   * 这一条与 `pageNo` 的重复键同源（都走 `legacySingleParameter`），但文案
   * 里的参数名不同 —— 一起验是因为它证明了两条端点用的是**同一份**判据，
   * 而不是各自抄了一遍。
   */
  test('重复键 → 请求参数 accessToken 格式错误', () => {
    expect(failureOf(() => requiredTokenOf(queryOf([['accessToken', 'a'], ['accessToken', 'b']]), 'accessToken')))
      .toEqual({ kind: 'validation', message: '请求参数 accessToken 格式错误' })
  })
})

describe('requiredTokensOf：重复键收集，逗号不切分', () => {
  /**
   * 重复键收集：`?a&b` → `['a','b']`，顺序保留。
   */
  test('重复键收集，顺序保留', () => {
    expect(requiredTokensOf(queryOf([['accessTokens', 'a'], ['accessTokens', 'b']])))
      .toEqual(['a', 'b'])
    expect(requiredTokensOf(queryOf([['accessTokens', 'only']]))).toEqual(['only'])
  })

  /**
   * **逗号不切分**：`?accessTokens=a,b` → `['a,b']`（一个元素）。
   *
   * 实测（`:48099`）：这条请求回 `200 true`，但库里一行都没删 —— 它把 `a,b`
   * 当一个令牌去比。若这里按逗号切，就会删掉两行，而回包仍然是 `true`：
   * 一个**静默多删**的缺陷，返回值上看不出来。
   *
   * 这与 `?ids=1,2` 那一族相反（那边逗号切分有实测依据）。不能统一：
   * `ids` 是编号列表，`accessTokens` 是原文列表，令牌本身可能含逗号。
   */
  test('逗号不切分', () => {
    expect(requiredTokensOf(queryOf([['accessTokens', 'a,b']]))).toEqual(['a,b'])
    expect(requiredTokensOf(queryOf([['accessTokens', 'a,b'], ['accessTokens', 'c,d']])))
      .toEqual(['a,b', 'c,d'])
  })

  /**
   * **缺键** → `请求参数 accessTokens 不能为空`。
   */
  test('缺键 → 请求参数 accessTokens 不能为空', () => {
    expect(failureOf(() => requiredTokensOf(queryOf([]))))
      .toEqual({ kind: 'validation', message: '请求参数 accessTokens 不能为空' })
  })

  /**
   * **任意一个元素为空 / 纯空格** → 整批 400 `访问令牌不能为空`。
   *
   * 这一条最容易写错成「跳过空的」。实测（`:48099`）：`?accessTokens=a&accessTokens=`
   * 回 400 `访问令牌不能为空`，`a` 也**没被删**。所以判空必须发生在逐个元素上，
   * 且任何一个不合格就整批拒。
   */
  test('任意一个元素为空 → 整批 400', () => {
    for (const pairs of [
      [['accessTokens', ''], ['accessTokens', 'a']],
      [['accessTokens', 'a'], ['accessTokens', '']],
      [['accessTokens', ' '], ['accessTokens', 'a']],
      [['accessTokens', 'a'], ['accessTokens', '  ']],
      [['accessTokens', '']],
    ] as const) {
      expect(failureOf(() => requiredTokensOf(queryOf(pairs.map(([name, value]) => [name, value] as const)))))
        .toEqual({ kind: 'validation', message: '访问令牌不能为空' })
    }
  })

  /**
   * 每个元素都 **trim**，与 `requiredTokenOf` 同一条口径。
   *
   * 实测依据同 `requiredTokenOf` 的那一条（`%20zz-a` 能删掉 `zz-a`）：
   * 单值版 trim，批删版也必须 trim，否则「同一个令牌走两条端点一个删得掉一个删不掉」。
   */
  test('每个元素都 trim', () => {
    expect(requiredTokensOf(queryOf([['accessTokens', ' a '], ['accessTokens', ' b ']])))
      .toEqual(['a', 'b'])
  })
})

describe('路由表：三条端点，其余不注册', () => {
  /**
   * 这张表是**静态的**（`RouteApp.routes` 在构造期就定），所以不需要数据库夹具，
   * 但仍要造实例：`routeApp` 是构造函数里 `defineRoutes()` 的产物，不在原型上。
   *
   * 直接 `new` 不造容器：`@inject(TokenReadService)` 只是把 token 记在装饰器
   * 元数据上，不传参时 `this.read` 是 `undefined`，而 `defineRoutes()` 只把它
   * 收进处理器闭包（调用时才求值），所以构造期不读它。
   *
   * ## 为什么要验「不注册」
   *
   * `/get` / `/create` / `/update` / `/export-excel` / `/simple-list` 在 JVM 上
   * **全部 404**（这张表只暴露「列 + 强退」）。在 TS 侧注册它们会让匿名矩阵从
   * `404|404` 变成 `405|401` —— 那是「端点存在」的信号，而前端会开始用它。
   * 所以「不在」与「在」一样是需要钉住的判据。
   */
  /**
   * 造一个 Controller 实例，只取它的路由表。
   *
   * 服务拿一个**会抛的桩**：`defineRoutes()` 把 `this.read` 收进处理器闭包，
   * 构造期一次都不调它。用桩而不是造数据库夹具，是因为这份用例验的是
   * 「登记了哪几条路由」这件静态事实 —— 需要数据库才能验的东西在
   * `token-read` / `token-write` 两份里。桩**会抛**而不是返回空，是为了让
   * 「构造期不该调它」这件事一旦被违反就立刻现形，而不是静默拿到空结果。
   */
  const readStub = TokenReadService.of(
    new Proxy({} as never, {
      get: (_target, property) => () => {
        throw new Error(`路由表用例不该调 read.${String(property)}()`)
      },
    }),
  )
  const tableOf = (): readonly string[] => {
    const controller = new TokenController(readStub)
    return controller.routeApp.routes.map((route) => `${route.method} ${route.path}`)
  }

  test('在的三条，且只有三条', () => {
    const table = tableOf()
    expect(table).toContain('GET /system/oauth2-token/page')
    expect(table).toContain('DELETE /system/oauth2-token/delete')
    expect(table).toContain('DELETE /system/oauth2-token/delete-list')
    expect(table).toHaveLength(3)
  })

  /**
   * 其余 CRUD 端点**一条都不在**。
   *
   * 名单照 `CrudController` 的动作（`get` / `create` / `update` / `export-excel` /
   * 六个别名）。逐条断言而不是「长度为 3」就够：长度对而内容是 `/get` `/create`
   * `/update` 也能过 —— 那时用户看到的恰好是「三个端点都在，但没有一个能用」。
   *
   * `/page` / `/delete` / `/delete-list` 三条**在**，所以它们不在这张名单里；
   * 它们的方法由上面那条用例钉。
   */
  test('其余 CRUD 端点一条都不在', () => {
    const table = tableOf()
    for (const action of [
      '/get', '/create', '/update', '/export-excel',
      '/list', '/list-all', '/list-all-simple', '/simple-list', '/list-by-condition',
    ]) {
      const path = `/system/oauth2-token${action}`
      expect(table.filter((entry) => entry.endsWith(` ${path}`))).toEqual([])
    }
  })

  /**
   * 没有 `PUT /delete` 这类「同路径换方法」的登记。
   *
   * 单独一条是因为上一条的过滤写法可能漏掉它：`405` 与 `404` 的分工全靠
   * 「这个方法没有登记过」，而多登记一个方法就足以让响应从 404 变成 405。
   */
  test('每一条路径只有一个方法', () => {
    const table = tableOf()
    const paths = table.map((entry) => entry.slice(entry.indexOf(' ') + 1))
    expect(new Set(paths).size).toBe(paths.length)
  })
})
