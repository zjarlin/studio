/**
 * 名称 → 标识（中文转拼音）。**本文件是全仓唯一的拼音切词处。**
 *
 * 与同目录 `identifier.ts` 的分工：那里只拼词（零依赖），这里负责「把中文名切成音节」。
 * 切词必须用词典，而词典有 155 KB —— 所以只有真正要「按名称自动生成标识」的宿主
 * （IoT 产品 / 设备 / 物模型 / 组件）才 import 本文件；只用 `pageTotal` 或 `isString`
 * 的包永远不会把它拖进构建。`pinyin-pro` 因此是**可选 peer**，不写进 dependencies：
 * 版本由宿主决定，与 `permission-meta` 的 `pinyin-slug.ts` 是同一条理由。
 *
 * 为什么必须用词典而不是手写字符表：`设备模型` → `sheBeiMoXing` 这类映射需要多音字与
 * 声调信息，任何手写表都会漏字，且漏字时生成的是**错的标识**（已进库，事后无法改名）。
 */
import { pinyin } from 'pinyin-pro'

import { IDENTIFIER_MAX_LENGTH, identifierFromTokens, uniqueIdentifier } from './identifier.ts'

/**
 * 名称 → 拼音音节数组。中文逐字切（`三相电表` → `san xiang dian biao`），
 * 非中文按整段保留（`DN100 水表` → `DN100`, `shui`, `biao`）。
 *
 * 逐字切而不是整词切：词典不做分词，`shebeimoxing` 这种「词边界」是猜的，换一个人名就变样；
 * 逐音节是确定性的，拼成 camelCase 后也便于人读。
 */
export function pinyinTokens(name: unknown): string[] {
  const text = String(name ?? '').trim()
  if (text === '') return []
  return pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive' })
}

/**
 * 名称 → 标识。`设备模型` → `sheBeiMoXing`，`三相电表` → `sanXiangDianBiao`，
 * `power meter` → `powerMeter`。名称里没有可用字母/数字时返回空串，
 * 由调用方决定是拦下保存还是回退到别的基名（本函数不编造 `untitled`）。
 */
export function identifierFromName(name: unknown, maxLength: number = IDENTIFIER_MAX_LENGTH): string {
  return identifierFromTokens(pinyinTokens(name), maxLength)
}

/** 名称 → 与既有标识不冲突的标识：重名时依次加 `2`、`3`…（见 `uniqueIdentifier`）。 */
export function uniqueIdentifierFromName(
  name: unknown,
  taken: Iterable<string>,
  maxLength: number = IDENTIFIER_MAX_LENGTH
): string {
  return uniqueIdentifier(identifierFromName(name, maxLength), taken, maxLength)
}
