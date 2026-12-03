/**
 * 资产引用下拉的候选项。
 *
 * 「切换画面 / 运行流程 / 运行脚本」三个动作的载荷都是资产标识（code），而作者看
 * 不到当前租户里有哪些标识——这正是后端报「事件引用了不存在或不属于当前租户的
 * SCREEN 资产：ss」的成因。宿主把资产清单交给编辑器后，这里把它整理成下拉需要的
 * 形状：去重、排序，并把文档里残留的当前值补成一条「已失效」候选项。
 *
 * 补失效项不是为了好看：历史图纸里的 key 可能在资产删除后仍留在文档里，直接丢掉
 * 会让 `<select>` 回落到第一项，保存时把用户没动过的引用静默改掉。补成失效项后，
 * 界面上还能看见原值，改不改由作者决定。
 *
 * 候选清单为空时同样补：本字段没有「降级成输入框」这条路 —— 同一个动作行里出现一个
 * 原生输入框、别的动作是下拉，作者会以为一半没接线（也正是「切成下拉吧」这条反馈的由来）。
 * 清单为空但有残留值时，那确实是个已失效的引用，必须让作者看见。
 */

/**
 * 候选项排序：先按显示名，再按标识；没有名称的用标识当显示名参与排序。
 * 只服务下拉的阅读顺序，不改变任何落库数据。
 */
function sortKey(option) {
  return option.name || option.code
}

function compareOptions(left, right) {
  // 同名的两条按标识排：只按显示名排会让「重复标识只保留一条」这类用例的顺序依赖输入顺序，
  // 而下拉顺序必须是可复现的（同样的资产清单每次渲染都该一样）。
  return sortKey(left).localeCompare(sortKey(right), 'zh-Hans-CN') || left.code.localeCompare(right.code)
}

/**
 * 下拉候选项：`choices` 是宿主按资产种类过滤后的清单。
 *
 * @param {readonly {code?: string, name?: string}[] | undefined} choices
 * @param {string | null | undefined} current 动作里当前引用的标识
 * @returns {{ code: string, name: string, missing: boolean }[]}
 */
export function assetReferenceOptions(choices, current) {
  const unique = new Map()
  for (const choice of Array.isArray(choices) ? choices : []) {
    const code = typeof choice?.code === 'string' ? choice.code.trim() : ''
    if (!code || unique.has(code)) continue
    unique.set(code, { code, name: typeof choice.name === 'string' ? choice.name : '', missing: false })
  }
  const options = [...unique.values()].sort(compareOptions)
  const code = typeof current === 'string' ? current.trim() : ''
  if (!code || unique.has(code)) return options
  return [...options, { code, name: '', missing: true }]
}
