// 语义原子类 → 无头皮肤契约的 `--ui-*` 令牌（不直接引 `--el-*`）。
//
// 这套配置由 SCADA 与 std-studio 共用：两边的业务都写 `text-muted` / `bg-surface` /
// `border-line` 这类语义类，值必须落到当前皮肤的 `--ui-*` 才能随换肤变化。
// `presetWind3` 不认识这些变量名，没有这层映射时这些类要么生成不出来、要么把
// `light` / `muted` 当成颜色。
import { defineConfig } from 'unocss'
import { presetWind3 } from 'unocss'

/**
 * `bg-primary/10` → `color-mix(...)`。
 *
 * 不能用 `--el-color-primary-rgb`：运行时换主题色只改 `--el-color-primary`，不改 `-rgb`，
 * 原子类颜色会停在初始主题；而且 Element Plus 只给 6 个语义色提供 `-rgb`。
 * 正则一个字都不能错：写错时 preset 会静默退回「有颜色、无 alpha」的结果。
 */
const alpha = (prefix: string, property: string) =>
  [
    new RegExp(`^${prefix}-(primary|danger|success|warning|info)\\/(\\d+)$`),
    ([, color, amount]: string[]) => ({
      [property]: `color-mix(in srgb, var(--ui-${color}) ${amount}%, transparent)`
    })
  ] as [RegExp, ([, color, amount]: string[]) => Record<string, string>]

export default defineConfig({
  presets: [presetWind3()],
  theme: {
    // 这五档与 `presetWind3` 默认值逐字对齐；后面是按原媒体查询补集登记的业务断点。
    // 必须用命名断点而不是 `min-[561px]:`：任意值变体按字符串排序，
    // 生成顺序会是 1181 < 561 < 861，窄屏覆盖反而写在最后一条，整块断点失效。
    breakpoints: {
      sm: '640px',
      md: '768px',
      lg: '1024px',
      xl: '1280px',
      '2xl': '1536px',
      // `max-width: 560 / 860 / 1180`（设备工作台）、`1400 / 1100`（产品/设备页）
      // 与 `760`（规则引擎表单）的补集。
      'bp-561': '561px',
      'bp-761': '761px',
      'bp-861': '861px',
      'bp-1101': '1101px',
      'bp-1181': '1181px',
      'bp-1401': '1401px'
    },
    colors: {
      // 语义原子类全部走无头皮肤契约的 `--ui-*`（不直接引 `--el-*`）；
      // 实际色值由当前皮肤的 `tokens` 决定，换皮肤时原子类跟着变。
      primary: 'var(--ui-primary)',
      // 五档色阶直接列出，不走色阶函数：皮肤域值就是这五档的 CSS 变量。
      'primary-light-3': 'var(--ui-primary-light-3)',
      'primary-light-5': 'var(--ui-primary-light-5)',
      'primary-light-7': 'var(--ui-primary-light-7)',
      'primary-light-8': 'var(--ui-primary-light-8)',
      'primary-light-9': 'var(--ui-primary-light-9)',
      danger: 'var(--ui-danger)',
      success: 'var(--ui-success)',
      warning: 'var(--ui-warning)',
      info: 'var(--ui-info)',
      // 面与线：没有透明度需求，直接映射。
      surface: 'var(--ui-bg-surface)',
      'surface-page': 'var(--ui-bg-page)',
      overlay: 'var(--ui-bg-overlay)',
      // 输入框 / 空白面：与行底色不同，皮肤单独给了输入面色。
      field: 'var(--ui-bg-input)',
      'fill-strong': 'var(--ui-bg-inset)',
      fill: 'var(--ui-bg-hover)',
      line: 'var(--ui-border)',
      'line-extra': 'var(--ui-border-subtle)',
      'line-lighter': 'var(--ui-border)',
      // 文字。
      strong: 'var(--ui-text-strong)',
      body: 'var(--ui-text)',
      muted: 'var(--ui-text-muted)',
      placeholder: 'var(--ui-text-placeholder)'
    },
    boxShadow: {
      // 不映射的话 `shadow-light` 会被当成颜色，输出 rgb(246 246 246)。
      light: 'var(--ui-shadow-light)',
      dark: 'var(--ui-shadow)'
    }
  },
  rules: [
    alpha('bg', 'background-color'),
    alpha('text', 'color'),
    alpha('border', 'border-color'),
    // `presetWind3` 的 `bg-surface/50` 会静默丢掉 alpha；这两条把面色的透明度补回来。
    [
      /^bg-surface\/(\d+)$/,
      ([, amount]: string[]) => ({
        'background-color': `color-mix(in srgb, var(--ui-bg-surface) ${amount}%, transparent)`
      })
    ],
    [
      /^bg-fill\/(\d+)$/,
      ([, amount]: string[]) => ({
        'background-color': `color-mix(in srgb, var(--ui-bg-hover) ${amount}%, transparent)`
      })
    ],
    // `content-start` 在 presetWind3 里是 `align-content: flex-start`（flex 语义），
    // 不是 grid 想要的 `start`；`ContentCard` 的正文需要后者。
    ['content-start-any', { 'align-content': 'start' }],
    // 业务里的 `.mono` 一直是这套固定字体栈；原样提升为原子类，避免各页再写一份。
    ['font-code', { 'font-family': "'SFMono-Regular', Consolas, 'Liberation Mono', monospace" }]
  ]
})
