#!/usr/bin/env node
// 页面组合的度量基线：把 README 里每个数字变成一条可复跑的命令。
//
// 为什么不用 README 里的几行 `rg`：
//   1. 「页面」不是一条 glob 能圈定的。最大的两个页面体（`ProjectWorkspace` 459 行、
//      `PluginMarketPanel` 323 行）住在 `frontend/views/**` 之外，只是被一行路由壳挂载；
//   2. `<style src="./x.css" />` 与 `<style scoped src="./x.css"></style>` 是两种写法，
//      只数 `<style` 标签会把 `rule-form.css`（5 个页面共用）与 `ProjectWorkspace.css`（459 行）
//      都记成 0；
//   3. 死分支判据（`variant` 联合里哪一支从未被命中）需要「调用点 → 所在模板分支」的可达性分析，
//      `grep` 只能数到直接字面量，会漏掉「A 的死分支里调用了 B，于是 B 也只剩死分支」这种传导。
//
// 用法（应用仓库根，或 studio 单独检出）：
//   node studio/scripts/composition-check/metrics.mjs [--json]
// 只读，永远退出 0：它是度量。门禁在 `cli.mjs`（批 0 落地后生效）。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyze, walkSources } from './analyze.mjs'

const here = dirname(fileURLToPath(import.meta.url))

/** 仓库根：宿主检出的本文件在 `studio/scripts/...`，studio 单独检出在 `scripts/...`。 */
function findRoot(start) {
  let dir = start
  let studioRoot = null
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, 'studio/packages')) && existsSync(join(dir, 'studio/package.json'))) {
      return { root: dir, packages: join(dir, 'studio/packages') }
    }
    if (existsSync(join(dir, 'packages')) && existsSync(join(dir, 'package.json'))) {
      // 宿主检出的 `studio/` 自己也有 `packages` 与 `package.json`；先记下它，继续向上找
      // 真正的应用根。找不到时才按 studio 单独检出处理。
      studioRoot ??= { root: dir, packages: join(dir, 'packages') }
    }
    dir = dirname(dir)
  }
  if (studioRoot) return studioRoot
  throw new Error(`找不到 studio/packages 或 packages（从 ${start} 上溯）`)
}

const { root, packages } = findRoot(here)
const result = analyze({
  root,
  sources: walkSources(packages),
  extraDirs: [join(root, 'ui/src')]
})
const out = { generated_at: new Date().toISOString().slice(0, 10), ...result }

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(out, null, 2))
  process.exit(0)
}

const pad = (n, w = 5) => String(n).padStart(w)
console.log(`[composition] 度量基线（${out.generated_at}，只读）`)
console.log(`\n页面范围`)
console.log(`  frontend/views/**/*.vue          ${pad(out.scope.views)}`)
console.log(`  views 之外被直接挂载的页面体       ${pad(out.scope.page_bodies)}（其中单挂载 ${out.scope.page_bodies_single_mount}）`)
console.log(`  合计「页面」单元                  ${pad(out.scope.page_units)}\n`)
console.log(`页面 CSS（跟随 <style src> 解析后的真实行数）`)
console.log(`  views 内联声明                   ${pad(out.css.views_inline)}`)
console.log(`  views <style src> 外部           ${pad(out.css.views_external)}`)
console.log(`  页面体内的样式                   ${pad(out.css.page_bodies_inline + out.css.page_bodies_external)}`)
console.log(`  合计（按页面累加）               ${pad(out.css.page_scope_total)}`)
console.log(`  合计（按文件去重）               ${pad(out.css.page_scope_distinct)}  ← 批次收尾用这一列\n`)
console.log(`views 内违规面`)
console.log(`  含 <style> 标签                  ${pad(out.views.with_style_tag)}`)
console.log(`  样式块真有声明                   ${pad(out.views.with_declarations)}`)
console.log(`  :deep(.el-*)                     ${pad(out.views.deep_el)} 处 / ${out.views.deep_el_files} 文件`)
console.log(`  字面量 style="..."               ${pad(out.views.static_style)} 处 / ${out.views.static_style_files} 文件`)
console.log(`  grid-template-columns            ${pad(out.views.grid)} 处 / ${out.views.grid_files} 文件`)
console.log(`  el-form-item                     ${pad(out.views.form_items)} 个 / ${out.views.form_items_ge6} 个文件 ≥6`)
console.log(`  原生 <details>                   ${pad(out.views.details)}\n`)
console.log(`全仓对照`)
console.log(`  .vue 文件（含 ui/src）           ${pad(out.repo.vue_files)}`)
console.log(`  :deep( 总数                      ${pad(out.repo.deep_all)}`)
console.log(`  含 grid-template-columns 的 .vue ${pad(out.repo.grid_template_files)}`)
console.log(`  手写两栏 minmax                  ${pad(out.repo.two_col_minmax_files)} 文件`)
console.log(`  ref(props.x) 复制 props          ${pad(out.repo.ref_props_files)} 文件`)
console.log(`  字面量 variant 联合              ${pad(out.literal_variants.length)} 个`)
console.log(`  高阶件使用面 ContentWrap / CardMatrix / ContentCard  ${out.high_level_users.ContentWrap} / ${out.high_level_users.CardMatrix} / ${out.high_level_users.ContentCard}\n`)
console.log(`ui-kit 组件库样式（${out.component_style.files} 个 .vue，${out.component_style.with_css} 个含真实声明）`)
{
  const c = out.component_style
  const share = (n) => (c.total ? `${((100 * n) / c.total).toFixed(0)}%` : '—')
  // 中文占两列：直接 padStart 会把「物理行数」和「声明条数」的数值错开一格。
  const displayWidth = (text) => [...text].reduce((n, ch) => n + (/[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 2 : 1), 0)
  const row = (label, value, suffix = '') => {
    const padding = ' '.repeat(Math.max(1, 34 - displayWidth(label)))
    console.log(`  ${label}${padding}${String(value).padStart(4)}${suffix}`)
  }
  row('物理行数（空行与注释不计）', c.physical_lines)
  row('声明条数（一条 transition 算一条）', c.total)
  row('可原子化 · 布局', c.layout, `  ${share(c.layout)}`)
  row('可原子化 · 皮肤', c.skin, `  ${share(c.skin)}`)
  row('三类许可 · @keyframes', c.keyframes)
  row('三类许可 · :deep(.el-*)', c.deep)
  row('三类许可 · 伪元素装饰', c.pseudo)
  row('其余（渐变 / SCSS 插值 / 字体平滑）', c.other)
  row('→ 批 1 要迁走的', c.migratable, `  (${share(c.migratable)})`)
  row('→ 允许留在 <style> 的', c.permitted + c.other, `  (${share(c.permitted + c.other)})`)
  console.log('  最大的五个文件（按可迁移声明数）')
  for (const f of c.files_detail.slice(0, 5)) {
    console.log(`    ${String(f.migratable).padStart(3)} 可迁移 / ${String(f.physical_lines).padStart(3)} 行  ${f.file}`)
  }
  console.log('')
}
console.log(`字面量 variant 的可达性`)
for (const v of out.literal_variants) {
  console.log(`  ${v.name}  (${v.file})`)
  console.log(`    值域 ${JSON.stringify(v.values)}  默认 ${JSON.stringify(v.default)}  活跃 ${JSON.stringify(v.live_values)}  死分支 ${JSON.stringify(v.dead_branches)}`)
  for (const c of v.callers) console.log(`      ← ${c}`)
}
console.log(`\n页面体（views 之外的真实页面）`)
for (const b of out.page_bodies) {
  const css = b.inline_lines + b.external.reduce((n, e) => n + e.lines, 0)
  console.log(`  ${pad(css)}  ${b.file}   ← ${b.via}${b.mounts > 1 ? `（共 ${b.mounts} 处挂载）` : ''}`)
}
if (out.css.shared_external_skins.length) {
  console.log(`\n被页面以 <style src> 共用的外部皮肤`)
  for (const s of out.css.shared_external_skins) console.log(`  ${pad(s.lines)}  ${s.file}`)
}
console.log(`\n复跑：node studio/scripts/composition-check/metrics.mjs --json`)
