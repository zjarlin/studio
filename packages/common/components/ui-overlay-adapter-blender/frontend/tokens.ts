/**
 * Blender/BUI 皮肤的语义令牌（`--ui-*` 名 → CSS 值）。
 *
 * 值直接引用 `styles.css` 里的 `--bui-*` 层级色：深色挂在 `:root`、浅色挂在 `.light`，
 * 所以这里只需声明一次，换深/浅色时 `--ui-*` 跟着变。
 * 业务只引 `--ui-*`；`--bui-*` 与 `--el-*` 都是这层映射的实现细节。
 */
export const blenderTokens: Readonly<Record<string, string>> = {
  // 面
  'bg': 'var(--bui-bg)',
  'bg-page': 'var(--bui-bg)',
  'bg-surface': 'var(--bui-panel)',
  'bg-overlay': 'var(--bui-panel)',
  'bg-inset': 'var(--bui-region)',
  'bg-hover': 'var(--bui-widget-hover)',
  'bg-status': 'var(--bui-region)',
  'bg-active': 'var(--bui-widget-selected)',
  'bg-accent': 'var(--bui-widget-selected)',
  'bg-input': 'var(--bui-region)',
  'bg-danger': 'var(--bui-widget)',
  // 文字
  'text': 'var(--bui-text)',
  'text-strong': 'var(--bui-text-strong)',
  'text-muted': 'var(--bui-muted)',
  'text-dim': 'var(--bui-muted)',
  'text-placeholder': 'var(--bui-faint)',
  'text-disabled': 'var(--bui-faint)',
  'text-accent': 'var(--bui-accent-hover)',
  'text-on-accent': '#ffffff',
  // 线
  'border': 'var(--bui-outline)',
  'border-strong': 'var(--bui-outline)',
  'border-subtle': 'var(--bui-border)',
  'divider': 'var(--bui-border)',
  // 强调 / 状态
  'accent': 'var(--bui-accent)',
  'accent-strong': 'var(--bui-accent-hover)',
  'primary': 'var(--bui-accent)',
  'primary-light-3': 'var(--bui-accent)',
  'primary-light-5': 'var(--bui-accent-hover)',
  'primary-light-7': 'var(--bui-region)',
  'primary-light-8': 'var(--bui-widget-hover)',
  'primary-light-9': 'var(--bui-widget)',
  'danger': 'var(--bui-danger)',
  'danger-light-7': 'var(--bui-widget)',
  'danger-light-9': 'var(--bui-widget)',
  'success': 'var(--bui-success)',
  'warning': 'var(--bui-warning)',
  'info': 'var(--bui-muted)',
  // 阴影 / 遮罩
  'shadow': 'var(--bui-shadow)',
  'shadow-light': 'var(--bui-shadow)',
  'shadow-dark': 'var(--bui-shadow)',
  'shadow-lighter': 'var(--bui-shadow)',
  'shadow-strong': 'var(--bui-shadow)',
  'scrim': 'var(--bui-bg)',
  'overlay': 'var(--bui-panel)',
  'bg-extra-light': 'var(--bui-region)',
  'bg-darker': 'var(--bui-region)',
  'color-white': 'var(--bui-text-strong)',
  'font-mono': 'ui-monospace, SFMono-Regular, Consolas, Liberation Mono, monospace',
  'warning-light-5': 'var(--bui-warning)',
  'warning-light-9': 'var(--bui-widget)',
  'warning-dark-2': 'var(--bui-warning)',
  'danger-light-5': 'var(--bui-danger)',
  'info-light-9': 'var(--bui-widget-selected)',
}
