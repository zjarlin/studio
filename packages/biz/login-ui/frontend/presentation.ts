import type { LoginConfiguration } from '@zjarlin/config-center'

export function loginColors(configuration: LoginConfiguration) {
  const { backgroundColor, backgroundOverlay, backgroundType } = configuration
  const [red, green, blue] = [1, 3, 5].map(offset => Number.parseInt(backgroundColor.slice(offset, offset + 2), 16))
  const light = backgroundType !== 'image' && red * 0.299 + green * 0.587 + blue * 0.114 > 165
  return {
    '--login-base': backgroundColor,
    '--login-overlay': String(backgroundOverlay),
    '--login-ink': light ? '#15213a' : '#f4f8ff',
    '--login-muted': light ? '#40506b' : '#c3d0e4',
    backgroundImage: backgroundType === 'gradient'
      ? 'linear-gradient(135deg, color-mix(in srgb, var(--el-color-primary) 18%, transparent), transparent 75%)'
      : undefined
  }
}
