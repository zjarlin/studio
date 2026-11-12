// 只读取：用 ui 宿主的真实依赖与页面包采集当前菜单目录，输出到 /tmp/new-catalog-now.json
import { writeFileSync } from 'node:fs'
import { collectMenuCatalog } from './src/menu-catalog.ts'
import { discoverPagePackages } from './src/page-packages.ts'

const root = '/Users/zjarlin/projects/water-treatment/ui'
const packages = discoverPagePackages(root)
const catalog = collectMenuCatalog(root, packages, ['src/pages', 'src/views'], {
  log: (message) => console.log(message),
})
writeFileSync('/tmp/new-catalog-now.json', JSON.stringify(catalog, null, 2))
const counts = catalog.menus.reduce((acc, m) => ({ ...acc, [m.type]: (acc[m.type] ?? 0) + 1 }), {} as Record<number, number>)
console.log('packages', packages.length, '| menus', catalog.menus.length, '| by type', JSON.stringify(counts))
console.log('buttons with permission', catalog.menus.filter((m) => m.type === 3 && m.permission).length)
