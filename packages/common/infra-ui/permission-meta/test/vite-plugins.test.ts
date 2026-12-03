// @vitest-environment node
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveConfig } from 'vite'
import { expect, it } from 'vitest'
import { vitePlugins } from '../frontend/vite-plugins.ts'

it('Vite 在初始化时执行直接依赖的插件，移除依赖后不再加载', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-vite-plugins-'))
  const dependency = join(root, 'node_modules', 'example-vite-plugin')
  const manifest = join(root, 'package.json')
  try {
    mkdirSync(dependency, { recursive: true })
    writeFileSync(join(dependency, 'package.json'), JSON.stringify({
      exports: { './vite-plugin': { import: './plugin.mjs' } },
    }))
    writeFileSync(join(dependency, 'plugin.mjs'), `export default () => ({
      name: 'example-vite-plugin',
      config: () => ({ define: { __EXAMPLE_PLUGIN_ACTIVE__: true } }),
    })`)
    const config = () => resolveConfig(
      { configFile: false, root, plugins: [vitePlugins(root)] },
      'serve',
    )

    writeFileSync(manifest, JSON.stringify({ dependencies: { 'example-vite-plugin': '*' } }))
    expect((await config()).define?.__EXAMPLE_PLUGIN_ACTIVE__).toBe(true)

    writeFileSync(manifest, JSON.stringify({ devDependencies: { 'example-vite-plugin': '*' } }))
    expect((await config()).define?.__EXAMPLE_PLUGIN_ACTIVE__).toBeUndefined()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
