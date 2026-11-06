// 从真实 CLI 输出生成临时宿主并构建，避免模板只在源码断言中通过。
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { frontendFiles, resolveFrontendConfig } from '../src/frontend.js'

const root = mkdtempSync(path.join(tmpdir(), 'page-anchor-host-'))
try {
  const studio = fileURLToPath(new URL('../../../../', import.meta.url))
  symlinkSync(studio, path.join(root, 'studio'), 'dir')
  const files = frontendFiles(root, 'example', resolveFrontendConfig(root), undefined, [], root)
  for (const [file, content] of files) {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const options = { cwd: path.join(root, 'ui'), stdio: 'inherit', env: { ...process.env, CI: 'true' } }
  execFileSync('npm', ['install', '--prefer-offline', '--ignore-scripts', '--no-audit', '--no-fund'], options)
  execFileSync('npm', ['run', 'build'], options)
} finally {
  rmSync(root, { recursive: true, force: true })
}
