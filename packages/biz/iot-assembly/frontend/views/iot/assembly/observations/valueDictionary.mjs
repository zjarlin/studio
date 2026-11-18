/**
 * 点位值字典：把「寄存器值 → 中文含义」的映射挂到点位上，并在展示时翻译。
 *
 * 背景：设备/网关的字典（如 `运行模式(0=STOP 1=RUN 2=PAUSE)`）过去只能塞进标题文本，
 * 值 `1` 在界面上仍显示 `1`，用户看不出它是 `RUN`。这里把字典变成可消费的结构。
 *
 * 字典有两种来源，按优先级：
 *  1. 内联 `valueMap`：随点位绑定保存，设备自带字典、不想建全局字典时用。
 *  2. `dictType`：引用系统字典（system_dict_data），复用既有字典维护与缓存。
 * 两者都缺省时不做任何翻译，展示与过去完全一致（不改变既有行为）。
 */

/** 从点位绑定里取出字典配置；没有则返回 undefined。 */
export function dictionaryOf(binding) {
  const parameters = binding && binding.parameters
  if (!parameters || typeof parameters !== 'object') {
    return undefined
  }
  const valueMap = parameters.valueMap
  const dictType = typeof parameters.dictType === 'string' ? parameters.dictType.trim() : ''
  const hasMap = valueMap && typeof valueMap === 'object' && Object.keys(valueMap).length > 0
  if (!hasMap && !dictType) {
    return undefined
  }
  return { valueMap: hasMap ? valueMap : undefined, dictType: dictType || undefined }
}

/** 把值规整成字典键：字典键在 JSON 里总是字符串，数值要按同一形态比较。 */
function dictionaryKey(value) {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false'
  }
  return String(value)
}

/**
 * 翻译一个采样值。
 *
 * @param value 原始值
 * @param dictionary dictionaryOf(...) 的结果
 * @param lookupDictType 引用系统字典时的查询函数 (dictType, value) => label|undefined
 * @returns 命中的标签；未命中返回 undefined（由调用方回退到原值展示）
 */
export function translateValue(value, dictionary, lookupDictType) {
  if (!dictionary) {
    return undefined
  }
  const key = dictionaryKey(value)
  if (dictionary.valueMap) {
    const hit = dictionary.valueMap[key]
    if (hit !== undefined && hit !== null && String(hit) !== '') {
      return String(hit)
    }
  }
  if (dictionary.dictType && typeof lookupDictType === 'function') {
    const label = lookupDictType(dictionary.dictType, value)
    if (label !== undefined && label !== null && String(label) !== '') {
      return String(label)
    }
  }
  return undefined
}

/**
 * 展示用文本：命中字典时输出 `标签`，未命中回退原值。
 * `showRaw` 为真时附带原始值（`RUN (1)`），便于现场核对寄存器实际读数。
 */
export function displaySampleValue(value, dictionary, lookupDictType, showRaw = false) {
  const label = translateValue(value, dictionary, lookupDictType)
  if (label === undefined) {
    return undefined
  }
  const key = dictionaryKey(value)
  return showRaw && key !== '' ? `${label} (${key})` : label
}

/**
 * 从点位描述里解析「值=含义」字典。
 *
 * 设备模板常见写法：`运行模式(0=STOP 1=RUN 2=PAUSE)`、`故障代码(0=正常)`。
 * 解析失败返回 undefined —— 宁可不解，也不猜错含义。
 */
export function parseValueMapFromText(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return undefined
  }
  const body = text.match(/[（(]([^（()）]*)[)）]/g)
  if (!body) {
    return undefined
  }
  const map = {}
  for (const segment of body) {
    const inner = segment.replace(/^[（(]/, '').replace(/[)）]$/, '')
    // 逐项匹配 `值=含义`；含义到下一个 `值=` 之前或串尾结束。
    const item = /(\d+)\s*=\s*([^0-9=]+?)(?=\s*\d+\s*=|$)/g
    let hit = item.exec(inner)
    while (hit) {
      const key = hit[1]
      const label = hit[2].trim()
      if (label !== '') {
        map[key] = label
      }
      hit = item.exec(inner)
    }
  }
  return Object.keys(map).length > 0 ? map : undefined
}
