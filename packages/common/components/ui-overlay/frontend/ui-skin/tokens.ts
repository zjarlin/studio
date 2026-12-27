/**
 * 无头 UI 皮肤的语义设计令牌。
 *
 * 业务样式只引 `--ui-*`（如 `color: var(--ui-text-muted)`、`border: 1px solid var(--ui-border)`），
 * 具体皮肤（Blender/BUI、Element Plus、组态…）在 `UiSkin.tokens` 里声明这些名字的值。
 * 业务因此不需要知道皮肤用 `--bui-*` 还是 `--scada-*`，换肤时也不改业务样式。
 *
 * 这里只出名字与默认值（中性的浅色中性色，够在任何皮肤下兜底），不写死任何皮肤的视觉。
 */
export const UI_TOKENS_STYLE_ID = 'zjarlin-ui-tokens'

/** 语义令牌名；每项对应一个 `--ui-*` 变量。 */
export const UI_TOKEN_NAMES = [
  'bg',
  'bg-page',
  'bg-overlay',
  'bg-surface',
  'bg-inset',
  'bg-hover',
  'bg-status',
  'bg-active',
  'bg-accent',
  'bg-input',
  'bg-danger',
  'text',
  'text-strong',
  'text-muted',
  'text-dim',
  'text-placeholder',
  'text-disabled',
  'text-accent',
  'text-on-accent',
  'border',
  'border-strong',
  'border-subtle',
  'divider',
  'accent',
  'accent-strong',
  'primary',
  'primary-light-3',
  'primary-light-5',
  'primary-light-7',
  'primary-light-8',
  'primary-light-9',
  'danger',
  'danger-light-7',
  'danger-light-9',
  'success',
  'warning',
  'info',
  'shadow',
  'shadow-light',
  'shadow-dark',
  'shadow-lighter',
  'shadow-strong',
  'scrim',
  'overlay',
  'bg-extra-light',
  'bg-darker',
  'color-white',
  'font-mono',
  'warning-light-5',
  'warning-light-9',
  'warning-dark-2',
  'danger-light-5',
  'info-light-9',
] as const

export type UiTokenName = (typeof UI_TOKEN_NAMES)[number]

/** 中性浅色兜底：只有业务引用 `--ui-*` 而没有任何皮肤提供时才会生效。 */
const FALLBACK: Readonly<Record<string, string>> = {
  'bg': '#f5f7fa',
  'bg-page': '#f5f7fa',
  'bg-overlay': '#ffffff',
  'bg-surface': '#ffffff',
  'bg-inset': '#f1f5f9',
  'bg-hover': '#e2e8f0',
  'bg-status': '#f1f5f9',
  'bg-active': '#e0f2fe',
  'bg-accent': '#dbeafe',
  'bg-input': '#ffffff',
  'bg-danger': '#fef2f2',
  'text': '#1f2a37',
  'text-strong': '#334155',
  'text-muted': '#5b6b7c',
  'text-dim': '#64748b',
  'text-placeholder': '#7c8c9c',
  'text-disabled': '#7c8c9c',
  'text-accent': '#0369a1',
  'text-on-accent': '#ffffff',
  'border': '#cbd5e1',
  'border-strong': '#94a3b8',
  'border-subtle': '#0f1b2814',
  'divider': '#0f1b2818',
  'accent': '#0284c7',
  'accent-strong': '#0ea5e9',
  'primary': '#0284c7',
  'primary-light-3': '#38bdf8',
  'primary-light-5': '#0284c766',
  'primary-light-7': '#dbeafe',
  'primary-light-8': '#dbeafe',
  'primary-light-9': '#dbeafe',
  'danger': '#b91c1c',
  'danger-light-7': '#fef2f2',
  'danger-light-9': '#fef2f2',
  'success': '#047857',
  'warning': '#b45309',
  'info': '#5b6b7c',
  'shadow': '#0f1b2824',
  'shadow-light': '#0003',
  'shadow-dark': '#0006',
  'shadow-lighter': '#0002',
  'shadow-strong': '#0f1b2840',
  'scrim': '#0f1b2859',
  'overlay': '#ffffff',
  'bg-extra-light': '#f8fafc',
  'bg-darker': '#e2e8f0',
  'color-white': '#ffffff',
  'font-mono': 'SFMono-Regular, Consolas, Liberation Mono, monospace',
  'warning-light-5': '#b4530933',
  'warning-light-9': '#fef3c7',
  'warning-dark-2': '#92400e',
  'danger-light-5': '#b91c1c33',
  'info-light-9': '#e0f2fe',
}

export function uiTokenName(name: string): `--ui-${string}` {
  return `--ui-${name}`
}

function declarationLine(name: string, value: string): string {
  return `  --ui-${name}: ${value}`
}

/** 皮肤声明里有名字、值也非空的令牌才算数；其余落回默认值。 */
function resolvedTokens(tokens: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> {
  const merged: Record<string, string> = {}
  for (const name of UI_TOKEN_NAMES) {
    const declared = tokens?.[name]?.trim()
    merged[name] = declared ? declared : FALLBACK[name]
  }
  return merged
}

/**
 * 把当前皮肤的令牌写进 `:root { … }` 样式表，并挂到 document.head。
 * 返回卸载函数；换肤时先调旧皮肤的卸载函数再调新的。
 */
export function applyUiTokens(tokens: Readonly<Record<string, string>> | undefined): () => void {
  const resolved = resolvedTokens(tokens)
  const css = `:root {\n${Object.keys(resolved).map((name) => declarationLine(name, resolved[name])).join('\n')}\n}\n`
  const element = document.createElement('style')
  element.id = UI_TOKENS_STYLE_ID
  element.dataset.uiTokens = ''
  element.textContent = css
  document.head.append(element)
  return () => element.remove()
}

/** 卸载令牌样式表（皮肤被注销 / 注册表释放时用）。 */
export function clearUiTokens(): void {
  document.getElementById(UI_TOKENS_STYLE_ID)?.remove()
}
