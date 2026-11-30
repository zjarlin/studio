// 中文名 → URL 片段。只在「人没写路径」时才需要，所以 pinyin-pro 是惰性解析的：
// 全站都写了显式 path 的项目根本不会加载它，也不会因为没装而报错。
//
// 为什么不自己维护字符表：中文名字是业务事实源，任何一张手写表都会漏字、多音字也永远跟不上。
// 为什么不把 pinyin-pro 写进本包 dependencies：它是构建期依赖，应该由宿主决定版本
// （宿主的 iot 表单已经在用它做标识符），本包再从宿主根解析，避免同一份词典被打进两处。
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

type Pinyin = (text: string, options: { toneType: 'none'; type: 'array'; nonZh: 'consecutive' }) => string[]
/** 只声明真正用到的那一个导出；本包不依赖 pinyin-pro，它的类型由宿主的安装决定。 */
interface PinyinModule { pinyin: Pinyin }

let cached: { root: string; pinyin: Pinyin } | undefined

/**
 * 从宿主根往上找 `node_modules/pinyin-pro`，找到就返回包的 package.json 绝对路径。
 *
 * 不用 `createRequire(root)('pinyin-pro')` 直接解析：那条路在解析失败时会回落到
 * `NODE_PATH` 与全局目录，于是「本机某个仓库装了」会被当成「宿主装了」——测试进程、
 * `tsx`、部分 CI 都会注入别的仓库的 `node_modules`，干净检出上就变成另一个结果。
 * 这里只认 Node 的目录链（宿主自己装，或 monorepo 提升到上级），与 `bun install --frozen-lockfile` 的
 * 真实结果一致；找不到就是没装，报错文案依然给出「装依赖 / 显式写 path」两条出路。
 */
function findPinyinManifest(root: string): string | null {
  let current = path.resolve(root)
  for (;;) {
    const candidate = path.join(current, 'node_modules', 'pinyin-pro', 'package.json')
    if (existsSync(candidate)) return candidate
    const parent = path.dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function loadPinyin(root: string): Pinyin | null {
  if (cached?.root === root) return cached.pinyin
  const manifest = findPinyinManifest(root)
  if (manifest === null) return null
  try {
    // 用包自己的 package.json 建 require 上下文：它的依赖（如果有）也从同一棵树解析。
    const module = createRequire(manifest)('.') as Partial<PinyinModule>
    const pinyin = typeof module.pinyin === 'function' ? module.pinyin : null
    // 只缓存成功结果：dev server 里装完依赖不必重启就生效，失败也没有额外的开销。
    if (pinyin !== null) cached = { root, pinyin }
    return pinyin
  } catch {
    return null
  }
}

export interface SlugOptions {
  /** 宿主项目根，用来定位 pinyin-pro。 */
  root: string
  /** 报错时说清楚是哪个字段：目录名 / 页面路径。 */
  what: string
}

/**
 * 中文串 → 逐音节连字符路径。
 *
 * `维修管理` → `wei-xiu-guan-li`，`文字生成 3D` → `wen-zi-sheng-cheng-3d`。
 * 逐音节切而不是整词切：pinyin-pro 不做分词，`weixiu-guanli` 这种「词边界」是猜的，
 * 换一个人名就变样；逐音节是确定性的，也便于人读。
 */
export function pinyinSlug(text: string, options: SlugOptions): string {
  const pinyin = loadPinyin(options.root)
  if (pinyin === null) {
    throw new Error(
      `无法把${options.what}「${text}」转成路径：从 ${path.join(options.root, 'package.json')} 解析不到 pinyin-pro。` +
        `请在宿主 package.json 的 dependencies 里加入 pinyin-pro（版本与宿主已用的保持一致即可），` +
        `或者给这个页面/目录显式写 path。`,
    )
  }
  const parts = pinyin(text.trim(), { toneType: 'none', type: 'array', nonZh: 'consecutive' })
  const tokens = parts
    .flatMap((part) => part.split(/[^A-Za-z0-9]+/))
    .map((token) => token.toLowerCase())
    .filter((token) => token !== '')
  if (tokens.length === 0) {
    throw new Error(`无法把${options.what}「${text}」转成路径：没有可用的字母或数字，请显式写 path`)
  }
  return tokens.join('-')
}

/** 已经是 ASCII 片段就原样保留（`faultList` 不该被改成 `fault-list`），中文才转拼音。 */
export function slugSegment(text: string, options: SlugOptions): string {
  const trimmed = text.trim()
  if (/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(trimmed)) return trimmed
  return pinyinSlug(trimmed, options)
}
