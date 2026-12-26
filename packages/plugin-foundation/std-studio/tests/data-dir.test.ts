import { expect, test } from 'bun:test'
import { posix, win32 } from 'node:path'
import { legacyStudioDataDirs, studioDataDir } from '../backend/data-dir.ts'

test('Linux 使用 XDG_DATA_HOME，缺省、空白与相对路径回退到 ~/.local/share', () => {
  const home = '/tmp/studio-home'
  expect(studioDataDir({ platform: 'linux', env: { XDG_DATA_HOME: '/tmp/xdg' }, home })).toBe(posix.join('/tmp/xdg', 'std-studio'))
  expect(studioDataDir({ platform: 'linux', env: {}, home })).toBe(posix.join(home, '.local', 'share', 'std-studio'))
  expect(studioDataDir({ platform: 'linux', env: { XDG_DATA_HOME: 'relative/xdg' }, home })).toBe(posix.join(home, '.local', 'share', 'std-studio'))
  expect(studioDataDir({ platform: 'linux', env: { XDG_DATA_HOME: '   ' }, home })).toBe(posix.join(home, '.local', 'share', 'std-studio'))
  expect(studioDataDir({ platform: 'freebsd', env: {}, home })).toBe(posix.join(home, '.local', 'share', 'std-studio'))
})

test('macOS 使用 Application Support，不受 XDG_DATA_HOME 影响', () => {
  const home = '/tmp/studio-home'
  expect(studioDataDir({ platform: 'darwin', env: { XDG_DATA_HOME: '/tmp/xdg' }, home }))
    .toBe(posix.join(home, 'Library', 'Application Support', 'std-studio'))
  expect(studioDataDir({ platform: 'darwin', env: { XDG_DATA_HOME: 'relative/xdg' }, home }))
    .toBe(posix.join(home, 'Library', 'Application Support', 'std-studio'))
  expect(legacyStudioDataDirs(home)).toEqual([posix.join(home, '.local', 'share', 'std-studio')])
})

test('Windows 优先 LOCALAPPDATA，空白或缺失时退到 APPDATA 与用户目录', () => {
  const home = 'C:/work/profile'
  expect(studioDataDir({ platform: 'win32', env: { LOCALAPPDATA: 'C:/local', APPDATA: 'C:/roaming' }, home }))
    .toBe(win32.join('C:/local', 'std-studio'))
  expect(studioDataDir({ platform: 'win32', env: { LOCALAPPDATA: '  ', APPDATA: 'C:/roaming' }, home }))
    .toBe(win32.join('C:/roaming', 'std-studio'))
  expect(studioDataDir({ platform: 'win32', env: { APPDATA: '   ' }, home }))
    .toBe(win32.join(home, 'AppData', 'Local', 'std-studio'))
  expect(studioDataDir({ platform: 'win32', env: {}, home }))
    .toBe(win32.join(home, 'AppData', 'Local', 'std-studio'))
})

test('属性：任意合法 home 与覆盖路径都只拼出当前平台的 std-studio 目录', () => {
  let seed = 0x2f6e2b1
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  }
  const pick = (alphabet: string) => {
    const length = 1 + Math.floor(next() * 12)
    let value = ''
    for (let index = 0; index < length; index += 1) {
      value += alphabet[Math.floor(next() * alphabet.length)]
    }
    return value
  }
  const segment = () => pick('abcdefghijklmnopqrstuvwxyz0123456789_-')
  for (let iteration = 0; iteration < 200; iteration += 1) {
    const home = `/tmp/${segment()}`
    const configured = `/tmp/${segment()}/${segment()}`
    const linux = studioDataDir({ platform: 'linux', env: { XDG_DATA_HOME: configured }, home })
    expect(linux).toBe(posix.join(configured, 'std-studio'))
    expect(linux.startsWith(configured + '/')).toBe(true)
    const relative = studioDataDir({ platform: 'linux', env: { XDG_DATA_HOME: segment() }, home })
    expect(relative).toBe(posix.join(home, '.local', 'share', 'std-studio'))
    const mac = studioDataDir({ platform: 'darwin', env: {}, home })
    expect(mac).toBe(posix.join(home, 'Library', 'Application Support', 'std-studio'))
    const windows = studioDataDir({ platform: 'win32', env: { LOCALAPPDATA: `C:/${segment()}` }, home: `C:/${segment()}` })
    expect(windows.endsWith('\\std-studio')).toBe(true)
    expect(windows.includes('/')).toBe(false)
    expect(legacyStudioDataDirs(home)).toEqual([posix.join(home, '.local', 'share', 'std-studio')])
  }
})
