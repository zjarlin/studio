// 命令装配：把「动作 + 快捷键」从壳内硬编码变成插件可贡献的资产。
//
// 参考「一切皆插件」：壳不该硬编码 Ctrl+K 打开菜单搜索这类绑定，
// 而应把命令暴露为可注册的资产，插件也能贡献自己的命令与快捷键。
// 内核只做确定性的收集、排序与按键匹配，不执行命令本身——执行由宿主决定。

import { resolveAssets } from './registry.mjs'

/** 命令贡献默认排序值，未声明 order 时排在同组末尾之前。 */
const DEFAULT_COMMAND_ORDER = 100

/**
 * 归一化快捷键描述。
 *
 * 接受 `Ctrl+K` / `Cmd+K` / `Ctrl+Shift+P` 这类写法；返回统一的小写键名与小写修饰键集合，
 * 便于与 KeyboardEvent 做与顺序无关的比较。`Cmd` 与 `Meta` 视为同一修饰键。
 */
export function normalizeKeybinding(binding) {
  const raw = String(binding ?? '').trim()
  if (!raw) {
    return undefined
  }
  const parts = raw
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
  if (parts.length === 0) {
    return undefined
  }
  const key = parts[parts.length - 1]
  if (!key) {
    return undefined
  }
  const modifiers = new Set()
  for (const part of parts.slice(0, -1)) {
    if (part === 'cmd' || part === 'meta' || part === 'command') modifiers.add('meta')
    else if (part === 'ctrl' || part === 'control') modifiers.add('ctrl')
    else if (part === 'alt' || part === 'option') modifiers.add('alt')
    else if (part === 'shift') modifiers.add('shift')
  }
  return { key, modifiers: [...modifiers].sort() }
}

/**
 * 收集一条命令声明的全部快捷键。
 *
 * `keybinding` 是单条写法，`keybindings` 是数组写法；两者可同时出现，用于声明主/备绑定
 * （例如 Windows 的 Ctrl+K 与 macOS 的 Cmd+K 语义不同，必须分别声明而不是隐式等价）。
 * 重复绑定按归一化结果去重，避免一个命令重复命中同一次按键。
 */
export function keybindingsOf(payload) {
  const declared = []
  if (payload?.keybinding !== undefined) declared.push(payload.keybinding)
  if (Array.isArray(payload?.keybindings)) declared.push(...payload.keybindings)
  const seen = new Set()
  const result = []
  for (const binding of declared) {
    const normalized = normalizeKeybinding(binding)
    if (!normalized) continue
    const signature = `${normalized.key}|${normalized.modifiers.join('|')}`
    if (seen.has(signature)) continue
    seen.add(signature)
    result.push({ ...normalized, text: String(binding).trim() })
  }
  return result
}

/** 全部命令贡献，按 order 稳定排序（同序按命令 key 升序）。 */
export function commandContributions(entries) {
  const source =
    entries ?? resolveAssets('command').map((entry) => ({ pluginId: entry.pluginId, asset: entry.asset }))
  return source
    .map((entry) => {
      const payload = entry?.asset?.payload ?? {}
      const keybindings = keybindingsOf(payload)
      return {
        pluginId: entry?.pluginId ?? '',
        key: entry?.asset?.key ?? '',
        title: String(payload.title ?? '').trim(),
        // 命令标识由资产声明（例如菜单搜索、页签刷新）；未声明时回落资产 key。
        command: String(payload.command ?? entry?.asset?.key ?? '').trim(),
        keybindings,
        // 主快捷键的显示文本，供快捷键提示使用。
        keybindingText: keybindings[0]?.text ?? '',
        order: Number.isFinite(payload.order) ? payload.order : DEFAULT_COMMAND_ORDER,
        payload
      }
    })
    .filter((item) => item.key && item.command)
    .sort((left, right) => left.order - right.order || left.key.localeCompare(right.key))
}

/**
 * 按键匹配：把 KeyboardEvent 的可比较字段转成与贡献相同的结构。
 *
 * 只暴露 `key` 与 `ctrlKey`/`metaKey`/`altKey`/`shiftKey` 四个布尔，
 * 便于纯函数测试，也不需要宿主构造真实事件对象。
 */
export function eventKeybinding(event) {
  const key = String(event?.key ?? '').toLowerCase()
  if (!key) {
    return undefined
  }
  const modifiers = []
  if (event?.ctrlKey === true) modifiers.push('ctrl')
  if (event?.metaKey === true) modifiers.push('meta')
  if (event?.altKey === true) modifiers.push('alt')
  if (event?.shiftKey === true) modifiers.push('shift')
  return { key, modifiers: modifiers.sort() }
}

function sameBinding(left, right) {
  if (!left || !right) return false
  return left.key === right.key && left.modifiers.join('|') === right.modifiers.join('|')
}

/** 某个按键事件命中的命令；未命中返回 undefined。 */
export function matchCommand(commands, event) {
  const pressed = eventKeybinding(event)
  if (!pressed) {
    return undefined
  }
  return (commands ?? []).find((item) =>
    (item.keybindings ?? []).some((binding) => sameBinding(binding, pressed))
  )
}

/** 按命令标识取贡献；宿主据此分发。 */
export function resolveCommand(commands, command) {
  const name = String(command ?? '').trim()
  if (!name) {
    return undefined
  }
  return (commands ?? []).find((item) => item.command === name)
}
