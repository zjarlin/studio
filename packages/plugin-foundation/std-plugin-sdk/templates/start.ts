import { existsSync } from 'node:fs'
import { join } from 'node:path'
import pkg from '../package.json'

const port = process.env.PORT ?? String(pkg.devPort)

function prepare() {
  if (!Bun.semver.satisfies(Bun.version, '>=1.4.5')) {
    throw Error(`当前 Bun ${Bun.version} 版本过低，请用 bun upgrade 升至 1.4.5 或更高版本。`)
  }
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw Error('PORT 必须是 1 到 65535 的整数。请修改 .env 或取消 PORT 设置。')
  }
  const files = ['bun.lock', 'bunfig.toml', 'vite.config.ts', 'scripts/tgm-runtime.mjs', 'scripts/dev.ts', 'index.html', 'backend/index.ts',
    ...pkg.devFiles,
    ...pkg.workspaces.map(dir => join(dir, 'package.json')),
    ...Object.values(pkg.dependencies).filter(v => v.startsWith('file:')).map(v => v.slice(5))]
  const missing = files.filter(path => !existsSync(path))
  if (missing.length) {
    throw Error(`仓库缺少 ${missing.join('、')}。请完整检出同一版本的仓库，不要单独下载内部包。`)
  }

  console.log(`[${pkg.name}] 正在检查依赖，首次启动会联网安装，请稍候…`)
  const result = Bun.spawnSync([process.execPath, 'install', '--frozen-lockfile'], {stdout:'ignore', stderr:'pipe'})
  if (result.exitCode !== 0) {
    const detail = result.stderr.toString()
    const hint = /lockfile|bun\.lock/i.test(detail) ? '请核对 package.json 和 bun.lock 是否来自同一提交。'
      : /EACCES|EPERM|PermissionDenied/i.test(detail) ? '请检查仓库目录和 Bun 缓存目录的写入权限。'
      : /ENOSPC|NoSpaceLeft/i.test(detail) ? '请释放磁盘空间。'
      : '请检查网络、代理和包源配置。'
    throw Error(`依赖安装失败。${hint}在仓库根目录执行 bun install --frozen-lockfile 查看详情。\n${detail.split('\n').find(line => line.includes('error:')) ?? ''}`)
  }
}

try {
  process.chdir(join(import.meta.dir, '..'))
  // 安装后必须由新进程解析依赖，避免沿用安装前的模块目录缓存。
  if (process.argv.includes('--prepare')) {
    prepare()
  } else {
    process.env.PORT = port
    await import('./dev.ts')
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  const safe = message.replace(/\w+:\/\/\S+/g, '[地址已隐藏]')
  const hint = /EADDRINUSE|already in use/i.test(safe) ? `端口 ${port} 已被占用。请关闭旧进程，或在 .env 中设置 PORT=${port === '5186' ? '5187' : '5186'} 后重试。`
    : /Cannot find|Cannot resolve|Could not resolve|native binding/i.test(safe) ? `模块加载失败：${safe}\n请执行 bun install --frozen-lockfile --force 后重试，不要跨电脑复制 node_modules。`
    : /[\u4e00-\u9fff]/.test(safe) ? safe : `${safe}\n请检查 Bun 版本和 .env 配置，执行 bun install --frozen-lockfile 后重试。`
  console.error(`[${pkg.name}] 启动失败：${hint}`)
  process.exit(1)
}
