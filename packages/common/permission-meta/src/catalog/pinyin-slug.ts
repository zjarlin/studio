// 中文名 → URL 片段。只在「人没写路径」时才需要，所以 pinyin-pro 是惰性解析的：
// 全站都写了显式 path 的项目根本不会加载它，也不会因为没装而报错。
//
// 为什么不自己维护字符表：中文名字是业务事实源，任何一张手写表都会漏字、多音字也永远跟不上。
// 为什么不把 pinyin-pro 写进本包 dependencies：它是构建期依赖，应该由宿主决定版本
// （宿主的 iot 表单已经在用它做标识符），本包再从宿主根解析，避免同一份词典被打进两处。
import { createRequire } from 'node:module'
import path from 'node:path'

type Pinyin = (text: string, options: { toneType: 'none'; type: 'array'; nonZh: 'consecutive' }) => string[]
/** 只声明真正用到的那一个导出；本包不依赖 pinyin-pro，它的类型由宿主的安装决定。 */
interface PinyinModule { pinyin: Pinyin }

let cached: { root: string; pinyin: Pinyin } | undefined

function loadPinyin(root: string): Pinyin | null {
  if (cached?.root === root) return cached.pinyin
  try {
    // 从宿主根解析：构建期插件跑在宿主的 Vite 进程里，宿主的 node_modules 才是权威位置。
    const requireFromHost = createRequire(path.join(root, 'package.json'))
    const module = requireFromHost('pinyin-pro') as Partial<PinyinModule>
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
