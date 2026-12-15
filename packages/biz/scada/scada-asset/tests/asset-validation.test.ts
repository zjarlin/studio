import { describe, expect, test } from 'bun:test'
import { isPlatformError, platformError } from '@zjarlin/platform-http-contract/shared'
import { exampleIndustrialScene } from '@zjarlin/scada-kernel/protocol'
import {
  deepEqual,
  normalizedSnapshot,
  validateApiResource,
  validateDrawingReferences,
  validateSymbolContent,
  validateSymbolSnapshot,
} from '../backend/asset-validation.ts'

/**
 * 校验模块里**只在图元写侧才跑得到**的那三条纯函数。
 *
 * 为什么单独一份文件而不是塞进 `asset-service.test.ts`：这三条不碰库，而那一份
 * 是「真 sql.js」用例集（每个 `describe` 都要先开库）。混进去会让这一份的
 * 失败信息里出现一堆无关的建表成本；而它们错起来的样子又很具体
 * （见下面每条用例的注释）。
 *
 * `validateSymbolSnapshot` 这一轮从**同步**改成了**异步**（`verify` 要回表核版本），
 * 改动的风险全在「遍历次序还在不在」—— 所以这里单独验一次短路次序，而不是只靠
 * service 那几条端到端用例（那几条只会看到最终文案）。
 */

/** 一份最小合法图元（一个路径部件，零端口）。 */
function symbol(code: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    category: '工艺',
    width: 64,
    height: 64,
    parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
    ports: [],
    signals: [],
    code,
    name: code,
    ...overrides,
  }
}

/** 一个只有 `code` 的复合图元（依赖列表由调用方给）。 */
function composition(
  code: string,
  definitions: readonly unknown[],
  symbolsUsed: readonly string[],
): Record<string, unknown> {
  // 尺寸必须**等于**局部场景尺寸（`validateSymbolSnapshot` 里那条判据），
  // 而场景尺寸下限是 320×240（`compositionNumber(width, 320, 8192)`），
  // 所以复合图元的 width/height 也只能是这两个值 —— 不能沿用 `symbol()` 的 64×64。
  return symbol(code, {
    width: 320,
    height: 240,
    composition: {
      version: 1,
      scene: {
        version: 1,
        width: 320,
        height: 240,
        nodes: symbolsUsed.map((child, index) => ({
          id: `node_${index}`,
          symbol: child,
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          label: '',
          state: 'idle',
          config: {},
          decoration: {},
          hidden: false,
        })),
        shapes: [],
        connections: [],
      },
      definitions,
    },
  })
}

async function failureOf(run: Promise<unknown>): Promise<{ kind: string; message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isPlatformError(caught)) {
    throw new Error(`期待平台错误，实际是：${String(caught)}`)
  }
  return { kind: caught.kind as string, message: caught.message }
}

describe('normalizedSnapshot：三处默认值的补齐', () => {
  test('`html` / `template` 缺 `parameters` 时补空数组（不递归进 dependencies）', () => {
    const normalized = normalizedSnapshot({
      html: { source: '<b/>' },
      template: { source: 'x' },
    })
    expect(normalized.html).toEqual({ source: '<b/>', parameters: [] })
    expect(normalized.template).toEqual({ source: 'x', parameters: [] })
  })

  test('给了 `parameters` 就原样保留（含显式空数组：不该被换成新数组）', () => {
    const parameters = [{ key: 'k', type: 'number', defaultValue: 1 }]
    const normalized = normalizedSnapshot({ html: { parameters } })
    expect((normalized.html as { parameters: unknown }).parameters).toBe(parameters)
  })

  test('`chart` 缺 `decimals` 时补 1；给了 0 就保留 0（不是「缺省或假值」）', () => {
    expect(normalizedSnapshot({ chart: { kind: 'LINE' } }).chart).toEqual({ kind: 'LINE', decimals: 1 })
    // `decimals: 0` 是合法值（0 位小数）：用 `|| 1` 写会让它变成 1。
    expect(normalizedSnapshot({ chart: { kind: 'LINE', decimals: 0 } }).chart)
      .toEqual({ kind: 'LINE', decimals: 0 })
  })

  test('`html.script` 是全空白时删键（`isBlank` 而不是 `isEmpty`）', () => {
    expect(normalizedSnapshot({ html: { script: '' } }).html).toEqual({ parameters: [] })
    // 只有换行的 script 与空 script 等价：新老快照的差异就落在这一种形状上。
    expect(normalizedSnapshot({ html: { script: '\n  \t' } }).html).toEqual({ parameters: [] })
    // 非空白的保留。
    expect(normalizedSnapshot({ html: { script: 'go()' } }).html)
      .toEqual({ script: 'go()', parameters: [] })
  })

  test('不改原对象（Kotlin 是 `toMutableMap()` 拷贝）', () => {
    const source = { html: { source: '<b/>' }, chart: { kind: 'BAR' } }
    normalizedSnapshot(source)
    expect(source).toEqual({ html: { source: '<b/>' }, chart: { kind: 'BAR' } })
  })

  test('非对象的 `html` / `chart` 一律跳过（`as? Map` 给 null）', () => {
    expect(normalizedSnapshot({ html: 'x', chart: 3 })).toEqual({ html: 'x', chart: 3 })
  })
})

describe('deepEqual：Kotlin `Map == Map` 的等价物', () => {
  test('键序无关；数组按位置比；多一个键就不等', () => {
    expect(deepEqual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true)
    expect(deepEqual({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    // `null` 与缺键不同：`{a:null}` 有两个键，`{}` 没有。
    expect(deepEqual({ a: null }, {})).toBe(false)
  })
})

describe('三维工坊图元', () => {
  const industrialSymbol = { type: 'pump', color: '#127788', size: [3, 2, 2], visual: { kind: 'preset' } }

  test('三维图元沿用全局图元的缩略图与快照校验', async () => {
    const asset = symbol('custom_pump', {
      industrialSymbol, category: '3D', width: 160, height: 160,
      parts: [{ id: 'preview', image: 'data:image/png;base64,iVBORw0KGgo=', x: 0, y: 0, width: 160, height: 160 }],
    })
    await validateSymbolSnapshot(asset)
    expect((await failureOf(validateSymbolContent({ ...asset, parts: [] }))).kind).toBe('validation')
  })

  test('拒绝混用配方、外部模型和未校验的形状', async () => {
    for (const fields of [
      { industrialSymbol, html: { source: '<p>test</p>' } },
      { industrialSymbol: { ...industrialSymbol, visual: { kind: 'glb', modelId: 'https://example.com/test.glb' } } },
      { industrialSymbol: { ...industrialSymbol, visual: { kind: 'sfc', shapes: [{}] } } },
    ]) {
      const failure = await failureOf(validateSymbolContent(symbol('custom_pump', fields)))
      expect(failure.kind).toBe('validation')
      expect(failure.message).toContain('三维图元')
    }
  })

  test('画面可独立回放已归档的版本，但不能在快照内夹带源码', async () => {
    const industrialScene = exampleIndustrialScene()
    const snapshot = { code: 'custom_pump', revision: '2', visual: { kind: 'preset' as const } }
    const equipment = industrialScene.equipment[0]
    if (!equipment) throw new Error('示例场景缺少设备')
    equipment.symbol = snapshot
    await validateDrawingReferences({ industrialScene }, [])
    Object.assign(snapshot, { source: 'arbitrary' })
    const failure = await failureOf(validateDrawingReferences({ industrialScene }, []))
    expect(failure.message).toContain('三维画面图元快照无效')
  })
})

describe('validateSymbolSnapshot：异步遍历的次序', () => {
  test('没有依赖时也调用一次 `verify`（根图元），且传的就是根对象本身', async () => {
    const root = symbol('custom_a')
    const seen: unknown[] = []
    await validateSymbolSnapshot(root, (snapshot) => {
      seen.push(snapshot)
    })
    // 根也走进 `visit(…, dependency = true)`：Kotlin 靠 `if (snapshot !== root)`
    // 在**回调里**跳过它，而不是靠遍历跳过 —— 这一条守的就是那个形状。
    expect(seen).toHaveLength(1)
    expect(seen[0]).toBe(root)
  })

  test('依赖逐个 `await`：报错次序与同步遍历一致（先版本、后环）', async () => {
    // `custom_child` 的版本校验失败，同时 `custom_root` 的依赖里还有一个不存在的图元。
    // 同步版本会先报版本错（`validateSymbolContent` → `verify` → 下钻）；异步版本必须一样。
    const root = composition('custom_root', [
      symbol('custom_child', { assetVersion: { id: 'bad id!', revision: 1 } }),
    ], ['custom_child'])
    const order: string[] = []
    const failure = await failureOf(validateSymbolSnapshot(root, (snapshot) => {
      order.push(String(snapshot.code))
      if (snapshot.code === 'custom_child') {
        throw platformError('validation', '版本')
      }
    }))
    // 报的是回调抛的那一句，不是「复合图元引用未知图元」。
    expect(failure).toEqual({ kind: 'validation', message: '版本' })
    expect(order).toEqual(['custom_root', 'custom_child'])
  })

  test('环：`A → B → A` 报环并带完整路径（依赖 DFS 走路径而不是已见集合）', async () => {
    const a = composition('custom_a', [composition('custom_b', [symbol('custom_a')], ['custom_a'])], ['custom_b'])
    expect(await failureOf(validateSymbolSnapshot(a)))
      .toEqual({ kind: 'validation', message: '图元包含环或标识无效：custom_a → custom_b → custom_a' })
  })

  test('同一图元在两条分支里各出现一次是合法复用（只有回边才是环）', async () => {
    const shared = symbol('custom_shared')
    const root = composition('custom_root', [shared], ['custom_shared', 'custom_shared'])
    // 两个节点引用同一个 code：`catalog` 里只有一条定义，两条分支各访问一次。
    await validateSymbolSnapshot(root)
  })

  test('嵌套深度超过 8 → 400（深度只在内层是复合图元时累加）', async () => {
    // 造 10 层：每层声明下一层为依赖。
    let leaf = symbol('custom_leaf')
    for (let level = 9; level >= 1; level -= 1) {
      leaf = composition(`custom_layer_${level}`, [leaf], [String(leaf.code)])
    }
    expect(await failureOf(validateSymbolSnapshot(leaf)))
      .toEqual({ kind: 'validation', message: expect.stringContaining('复合图元嵌套深度超过 8') as never })
  })

  test('快照超过 4 MiB → 400「图元快照超过 4 MiB」', async () => {
    const huge = symbol('custom_huge', { note: 'x'.repeat(4 * 1024 * 1024 + 1) })
    expect(await failureOf(validateSymbolSnapshot(huge)))
      .toEqual({ kind: 'validation', message: '图元快照超过 4 MiB' })
  })

  test('依赖必须与节点引用完全一致（多声明或少声明都拒，但报的不是同一句）', async () => {
    // 多声明：节点只用了 `custom_a`，依赖里却给了两条 —— 这一条只在
    // `validateSymbolSnapshot` 自己的 `used != catalog.keys` 判据上失败
    // （`validateSymbolContent` 那一遍是能过的：节点引用的图元都在依赖里）。
    const extra = composition('custom_root', [symbol('custom_a'), symbol('custom_b')], ['custom_a'])
    expect(await failureOf(validateSymbolSnapshot(extra)))
      .toEqual({ kind: 'validation', message: '复合图元依赖必须与节点引用完全一致' })

    // 少声明：节点用了 `custom_b`，依赖里没有它 —— 报错发生在**更早**的
    // `validateSymbolContent` → `validateCompositionContent` 末尾那道
    // `validateDrawingReferences`（局部场景按画面规则再查一遍引用），
    // 而不是后面的 `复合图元引用未知图元`。Kotlin 的次序与之相同：
    // `validateSymbolContent(definition)` 在 `used != catalog.keys` 之前。
    const missing = composition('custom_root', [symbol('custom_a')], ['custom_a', 'custom_b'])
    expect(await failureOf(validateSymbolSnapshot(missing)))
      .toEqual({
        kind: 'validation',
        message: '画面引用了不存在或不属于当前租户的图库图元：custom_b',
      })
  })
})

/**
 * 接口内容校验（`validateResource("API", …)` 那一支）。
 *
 * 判据本身不在这里实现 —— 它来自 `@zjarlin/scada-evaluator/assets.mjs` 的
 * `validateApiContent()`（运行态沙箱用的同一份文件）。本包只负责把它的裸
 * `Error` 翻成 `platformError('validation', …)`，所以这里验的是**这层翻译**：
 *
 * 1. `kind` 必须是 `validation`（翻错了会变成 500 或「未知错误」）；
 * 2. 文案**原样透传**（前端按字符串分支，改一个字就是改协议）；
 * 3. 合法内容不抛（九条内置声明就是这一条的端到端证据，见 `api-asset.test.ts`）。
 */
describe('validateApiResource：裸 Error → 平台 400', () => {
  test('缺 method → 400，文案与沙箱一致', () => {
    let thrown: unknown = null
    try {
      validateApiResource({ url: '/x' })
    } catch (error) {
      thrown = error
    }
    expect(isPlatformError(thrown)).toBe(true)
    expect((thrown as { kind?: string }).kind).toBe('validation')
    expect((thrown as Error).message).toBe('接口方法只支持 GET、POST、PUT、PATCH、DELETE 或 HEAD')
  })

  test('宿主相对路径不接受带协议头的地址', () => {
    let thrown: unknown = null
    try {
      validateApiResource({ transport: 'host', method: 'GET', url: 'https://example.com/x' })
    } catch (error) {
      thrown = error
    }
    expect(isPlatformError(thrown)).toBe(true)
    expect((thrown as Error).message).toBe('宿主接口必须使用安全的根相对路径')
  })

  test('多出未支持的字段也被拒（不是「忽略未知字段」）', () => {
    let thrown: unknown = null
    try {
      validateApiResource({ method: 'GET', url: '/x', extra: 1 })
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe('接口内容包含未支持字段')
  })

  test('九条内置声明的形状全部通过（含 multipart 上传那一条）', () => {
    // 这里只断「不抛」：逐字内容与落库字节在 `api-asset.test.ts` 里对。
    for (const content of [
      { transport: 'host', method: 'GET', url: '/iot/scada-asset/pages/{{code}}', params: '{{params}}' },
      { transport: 'host', method: 'POST', url: '/iot/scada-asset/pages', data: '{{data}}' },
      { transport: 'host', method: 'POST', url: '/infra/file/upload', requestType: 'multipart' },
      { transport: 'host', method: 'PUT', url: '/system/user/profile/update', data: '{{data}}' },
      { method: 'GET', url: 'https://example.com/a' },
    ]) {
      expect(() => validateApiResource(content)).not.toThrow()
    }
  })
})
