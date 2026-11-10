import assert from 'node:assert/strict'
import test from 'node:test'

import { LogoFileError, logoFileAccept, readLogoFile } from './logoFile.ts'

/**
 * 用最小替身驱动 readLogoFile：Node 里没有 File/FileReader/Image/window，
 * 这里只模拟「读取成功 + 解码成功」这一条路径，校验规则本身由生产代码保证。
 */
class FakeFile {
  constructor(content, name, options = {}) {
    this.name = name
    this.type = options.type ?? ''
    this.size = content[0]?.length ?? 0
  }
  slice() {
    return this
  }
}

class FakeFileReader {
  readAsDataURL() {
    this.result = 'data:image/png;base64,xx'
    this.onload()
  }
}

class FakeImage {
  set src(_value) {
    this.naturalWidth = 16
    this.naturalHeight = 16
    this.onload()
  }
}

/** 在替身环境里跑一次，结束后原样恢复。 */
const withBrowser = (run) => async () => {
  const saved = {
    File: globalThis.File,
    FileReader: globalThis.FileReader,
    Image: globalThis.Image,
    window: globalThis.window
  }
  globalThis.File = FakeFile
  globalThis.FileReader = FakeFileReader
  globalThis.Image = FakeImage
  globalThis.window = { setTimeout, clearTimeout }
  try {
    await run()
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete globalThis[key]
      } else {
        globalThis[key] = value
      }
    }
  }
}

test('接受 SVG/PNG/JPEG/WebP/ICO 扩展名', () => {
  assert.equal(logoFileAccept, '.svg,.png,.jpg,.jpeg,.webp,.ico')
})

test(
  '不支持的扩展名报 logoUnsupported',
  withBrowser(async () => {
    await assert.rejects(
      () => readLogoFile(new File(['x'], 'logo.gif', { type: 'image/gif' })),
      (error) => error instanceof LogoFileError && error.messageKey === 'setting.logoUnsupported'
    )
  })
)

test(
  '超过 1 MB 报 logoTooLarge',
  withBrowser(async () => {
    const big = new File(['x'], 'logo.png', { type: 'image/png' })
    big.size = 1024 * 1024 + 1
    await assert.rejects(
      () => readLogoFile(big),
      (error) => error instanceof LogoFileError && error.messageKey === 'setting.logoTooLarge'
    )
  })
)

test(
  '合法图标返回 data URL',
  withBrowser(async () => {
    const file = new File(['x'], 'logo.png', { type: 'image/png' })
    file.size = 1024
    assert.equal(await readLogoFile(file), 'data:image/png;base64,xx')
  })
)

test(
  '词条前缀可切换（生成的宿主用 settings.）',
  withBrowser(async () => {
    const { configureLogoFileMessages } = await import('./logoFile.ts')
    configureLogoFileMessages('settings')
    try {
      await assert.rejects(
        () => readLogoFile(new File(['x'], 'logo.gif', { type: 'image/gif' })),
        (error) => error instanceof LogoFileError && error.messageKey === 'settings.logoUnsupported'
      )
    } finally {
      configureLogoFileMessages('setting')
    }
  })
)
