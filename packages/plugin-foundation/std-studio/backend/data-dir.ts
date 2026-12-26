import { homedir } from 'node:os'
import { isAbsolute, posix, win32 } from 'node:path'

export interface StudioDataDirOptions {
  platform?: NodeJS.Platform
  env?: Record<string, string | undefined>
  home?: string
}

/**
 * 应用数据目录：
 * - Linux/其他 POSIX：$XDG_DATA_HOME/std-studio（相对路径按 XDG 规范忽略），缺省 ~/.local/share/std-studio
 * - macOS：~/Library/Application Support/std-studio
 * - Windows：%LOCALAPPDATA%/std-studio，缺省退到 %APPDATA%，再退到用户目录
 */
export function studioDataDir(options: StudioDataDirOptions = {}): string {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA?.trim() || env.APPDATA?.trim() || win32.join(home, 'AppData', 'Local')
    return win32.join(base, 'std-studio')
  }
  if (platform === 'darwin') {
    return posix.join(home, 'Library', 'Application Support', 'std-studio')
  }
  const configured = env.XDG_DATA_HOME?.trim()
  const base = configured && isAbsolute(configured) ? configured : posix.join(home, '.local', 'share')
  return posix.join(base, 'std-studio')
}

/** 旧版本在所有平台都写 ~/.local/share/std-studio，macOS/Windows 升级时从这里迁移。 */
export function legacyStudioDataDirs(home = homedir()): string[] {
  return [posix.join(home, '.local', 'share', 'std-studio')]
}
