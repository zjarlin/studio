import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../frontend/catalog/catalog.mjs'
import { templateProperties } from '../frontend/template/symbol-runtime.mjs'
// 图元的几何已种入数据库（iot-scada 的 V20261117_010000 起四批迁移）：
// 这里校验的就是「库里的那一份」—— 真跑 SQLite 迁移链读出来，源码树里没有 JSON 副本。
import { loadSymbolBatch } from '../frontend/catalog/symbol-database.mjs'

const INDUSTRIAL_SYMBOLS = await loadSymbolBatch(1)

const base = {
  code: 'custom_component',
  category: '项目图库',
  width: 128,
  height: 128,
  parts: [{ id: 'frame', d: 'M 8 8 H 120 V 120 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }],
  ports: [],
  signals: []
}

test('组件图元只保存组件键，不保存源码', () => {
  const validated = validateSymbolDefinition({ ...base, component: { key: 'process-value-display' } })
  assert.deepEqual(validated.component, { key: 'process-value-display' })
  assert.equal(validated.html, undefined)
  assert.equal(validated.template, undefined)
})

test('模板参数 array 类型与 8192 尺寸上限均通过，非法数组与越界尺寸被拒', () => {
  const ok = validateSymbolDefinition({
    ...base,
    template: {
      source: '<rect x="0" y="0" width="8" height="8"/>',
      parameters: [{ name: 'rows', type: 'array', value: [{ label: 'a', pct: 50 }] }]
    }
  })
  assert.equal(ok.template.parameters[0].type, 'array')
  assert.throws(
    () => validateSymbolDefinition({ ...base, template: { source: '<rect/>', parameters: [{ name: 'rows', type: 'array', value: 'x' }] } }),
    /参数默认值与类型不一致/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, template: { source: '<rect/>', parameters: [{ name: 'rows', type: 'array', value: [{ x: 'y'.repeat(40000) }] }] } }),
    /参数默认值与类型不一致/
  )
  assert.equal(validateSymbolDefinition({ ...base, width: 1920, height: 226 }).width, 1920)
  assert.throws(() => validateSymbolDefinition({ ...base, width: 8193 }), /尺寸或部件数量无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, width: 15 }), /尺寸或部件数量无效/)
})

test('属性面板把 array 型模板参数当作 json 控件，标量参数保持原有 kind', () => {
  const symbol = {
    ...base,
    template: {
      source: '<rect x="0" y="0" width="8" height="8"/>',
      parameters: [
        { name: 'rows', type: 'array', value: [{ label: 'a', pct: 50 }] },
        { name: 'title', type: 'string', value: '标题' },
        { name: 'count', type: 'number', value: 3 },
        { name: 'on', type: 'boolean', value: true }
      ]
    }
  }
  const kinds = Object.fromEntries(templateProperties(symbol).map((item) => [item.key, item.kind]))
  assert.deepEqual(kinds, { rows: 'json', title: 'text', count: 'number', on: 'boolean' })
  assert.deepEqual(templateProperties(symbol).find((item) => item.key === 'rows')?.default, [{ label: 'a', pct: 50 }])
})

test('图元声明的 properties 中文标签经校验保留，并成为模板参数的属性面板标签', () => {
  const symbol = validateSymbolDefinition({
    ...base,
    template: {
      source: '<rect x="0" y="0" width="8" height="8"/>',
      parameters: [
        { name: 'label', type: 'string', value: '流量' },
        { name: 'value', type: 'number', value: 68.5 }
      ]
    },
    properties: [
      { key: 'label', label: '变量名称', kind: 'text', default: '流量' },
      { key: 'value', label: '示数', kind: 'number', default: 68.5 }
    ]
  })
  const byKey = Object.fromEntries(templateProperties(symbol).map((item) => [item.key, item]))
  assert.equal(byKey.label.label, '变量名称')
  assert.equal(byKey.value.label, '示数')
  // 未声明中文名的参数仍回落到参数名。
  assert.equal(templateProperties({ ...base, template: { source: '<rect/>', parameters: [{ name: 'count', type: 'number', value: 3 }] } })[0].label, 'count')
  assert.throws(() => validateSymbolDefinition({ ...base, properties: [{ key: 'bad key' }] }), /图元属性键无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, properties: [{ key: 'a' }, { key: 'a' }] }), /图元属性键重复/)
  assert.throws(() => validateSymbolDefinition({ ...base, properties: [{ key: 'a', label: ' ' }] }), /图元属性标签无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, properties: [{ key: 'a', kind: 'wat' }] }), /图元属性类型无效/)
})

test('组件键必须是字母开头的标识符', () => {
  for (const key of ['', '1abc', 'has space', 'a'.repeat(65), '-lead']) {
    assert.throws(() => validateSymbolDefinition({ ...base, component: { key } }), /组件键无效/)
  }
  assert.throws(() => validateSymbolDefinition({ ...base, component: { key: 'ok', src: 'x' } }), /未支持字段/)
  assert.throws(() => validateSymbolDefinition({ ...base, component: 'process-value-display' }), /组件声明无效/)
})

test('组件图元与模板 / HTML / SVG / 图表互斥', () => {
  const component = { key: 'process-value-display' }
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, html: { source: '<b>x</b>', parameters: [] } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, template: { source: '<rect/>', parameters: [] } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, svg: { source: '<svg/>' } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, chart: { kind: 'LINE' } }),
    /不能再写模板、HTML、SVG 或图表/
  )
})

test('内置工业图元都不带组件键', () => {
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    assert.equal(symbol.component, undefined, symbol.code)
  }
})

// 内置图元是手写数组，不经过 validateSymbolDefinition 就会漏掉「部件 id 重复」这类错。
// 实测抓到过 rotary-valve 把同一个圆画了两遍、两片都用 id=case：渲染只认第一个，第二片静默丢失。
test('每个内置图元都通过同一套定义校验，部件 id 不重复', () => {
  const failures = []
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    try {
      validateSymbolDefinition(symbol)
    } catch (error) {
      failures.push(`${symbol.code}: ${error.message}`)
      continue
    }
    const ids = symbol.parts.map((part) => part.id)
    if (new Set(ids).size !== ids.length) failures.push(`${symbol.code}: 部件 id 重复`)
  }
  assert.deepEqual(failures, [], `内置图元未通过校验：\n${failures.join('\n')}`)
})

test('重复部件 id 一定被拒（负样本）', () => {
  // 上面那条如果写成「只校验不抽查」，id 重复被人为放过也看不出来，所以钉一条负样本。
  const duplicated = {
    ...base,
    parts: [
      { id: 'case', d: 'M 8 8 H 60 V 60 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'case', d: 'M 68 68 H 120 V 120 H 68 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }
    ]
  }
  assert.throws(() => validateSymbolDefinition(duplicated), /部件标识无效/)
})

test('多文件源码包随图元归一化保留且与输入隔离，非法文件不能进入图库', () => {
  const sourcePackage = {
    version: 1,
    entry: 'Main.vue',
    dependencies: ['vue'],
    files: [{ path: 'Main.vue', content: '<template><p>示例</p></template>' }]
  }
  const html = {
    source: '<div id="symbol-vue-root"></div><script>window.example = true</script>',
    parameters: [],
    sourcePackage
  }
  const normalized = validateSymbolDefinition({ ...base, html })
  assert.deepEqual(normalized.html.sourcePackage, sourcePackage)
  sourcePackage.files[0].content = '改坏原对象'
  assert.equal(normalized.html.sourcePackage.files[0].content, '<template><p>示例</p></template>')
  assert.throws(() => validateSymbolDefinition({
    ...base,
    html: { ...html, sourcePackage: { ...sourcePackage, entry: '../Main.vue' } }
  }), /入口/)
  assert.throws(() => validateSymbolDefinition({
    ...base,
    html: { ...html, sourcePackage: { ...sourcePackage, dependencies: ['vue', 'axios'] } }
  }), /依赖/)
})

test('带脚本的 HTML 图元可以存：远程图片/外链样式不再拦保存', () => {
  // 这正是最常见的一类图元（canvas + 脚本 + 服务器图片）。早先两条路径共用
  // 「静态快照必须清洗成功」这一条判据，于是它根本存不进图元库。
  const html = {
    source:
      '<canvas id="c" width="64" height="64"></canvas>' +
      '<img src="https://cdn.example/logo.png">' +
      '<style>@import url(https://cdn.example/theme.css);</style>' +
      '<script>document.getElementById("c").getContext("2d").fillRect(0,0,8,8)</script>'
  }
  const normalized = validateSymbolDefinition({ ...base, html })
  // 源码逐字保留：实时文档要的就是作者写的这一份。
  assert.equal(normalized.html.source, html.source)
})

test('没有脚本的 HTML 图元仍然要求快照画得出东西', () => {
  // 没有脚本时快照是它唯一的显示路径：清洗后空白 = 保存后整块空白，
  // 所以这条判据必须留着（否则作者会以为「保存成功了但图元坏了」）。
  // 没有脚本、也没有文字/图形/控件：快照是空白，保存后整块空白。
  assert.throws(
    () => validateSymbolDefinition({ ...base, html: { source: '<div></div>' } }),
    /没有可见内容/
  )
  // 有脚本就不拦：脚本可能自己往 DOM 里插内容（playground 语义）。
  assert.equal(
    validateSymbolDefinition({ ...base, html: { source: '<div></div><script>var a = 1</script>' } }).html.source,
    '<div></div><script>var a = 1</script>'
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, html: { source: '<div style="background:url(https://x/a.png)">a</div>' } }),
    /外部样式或资源/
  )
})

// 端口语义是「图元自己的声明」：3D 转换层不许再按设备类型猜介质，
// 所以这些断言同时锁住「声明被保留」与「内置图元不缺口」。
test('内置图元的端口声明了介质与方向，转换层无需推断', () => {
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    for (const port of symbol.ports) {
      if (port.mechanical) {
        assert.equal(port.medium, undefined, `${symbol.code}.${port.id}`)
        assert.equal(port.direction, undefined, `${symbol.code}.${port.id}`)
        continue
      }
      // 仪表与管段没有 3D 设备族，只给锚点；其余图元必须声明介质与方向。
      if (!symbol.equipmentType) continue
      assert.ok(port.medium, `${symbol.code}.${port.id} 缺少 medium`)
      assert.ok(port.direction, `${symbol.code}.${port.id} 缺少 direction`)
    }
  }
})

test('离心泵的介质与流向与工艺一致，风机走气路', () => {
  const pump = INDUSTRIAL_SYMBOLS.find((symbol) => symbol.code === 'centrifugal-pump')
  assert.deepEqual(pump.ports.map((port) => [port.id, port.medium, port.direction]), [
    ['in', 'process', 'in'],
    ['out', 'process', 'out']
  ])
  const fan = INDUSTRIAL_SYMBOLS.find((symbol) => symbol.code === 'fan')
  assert.deepEqual([...new Set(fan.ports.map((port) => port.medium))], ['air'])
  // 电机只有机械出轴：它不能带 medium，否则会凭空生成一个工艺口。
  const motor = INDUSTRIAL_SYMBOLS.find((symbol) => symbol.code === 'motor')
  assert.deepEqual(motor.ports, [{ id: 'shaft', x: 120, y: 64, mechanical: true }])
})

test('只有真实存在 3D 设备族的图元才声明 equipmentType', () => {
  const expected = {
    'centrifugal-pump': 'pump', 'gear-pump': 'pump', motor: 'motor', fan: 'blower', compressor: 'blower',
    // 格栅渠与带式脱水机此前只在 three-bridge 的 symbolMapping 里有族，
    // catalog 缺声明会让「按钮路径」与「Agent 路径」对同一图元得到不同结果，这里锁定两份事实源一致。
    'bar-screen': 'filter', 'sludge-dewatering': 'scraper',
    'submersible-pump': 'pump', 'screw-pump': 'pump', 'dosing-pump': 'pump', 'roots-blower': 'blower',
    'gate-valve': 'valve', 'control-valve': 'valve', 'check-valve': 'valve', 'solenoid-valve': 'valve',
    'butterfly-valve': 'valve', 'ball-valve': 'valve', 'globe-valve': 'valve',
    'safety-valve': 'valve', 'pressure-reducing-valve': 'valve', 'foot-valve': 'valve',
    'sluice-gate': 'valve', 'pneumatic-ball-valve': 'valve', 'electric-gate-valve': 'valve',
    'pinch-valve': 'valve', 'air-release-valve': 'valve',
    'vertical-tank': 'tank', 'horizontal-tank': 'tank', 'pressure-vessel': 'tank', reactor: 'tank',
    'dosing-tank': 'tank', digester: 'tank',
    filter: 'filter', 'heat-exchanger': 'heat-exchanger', 'cooling-tower': 'cooling-tower',
    'activated-carbon': 'filter',
    'rectangular-basin': 'basin', 'aeration-basin': 'basin', 'membrane-bioreactor': 'basin',
    'grit-chamber': 'basin', 'uv-disinfection': 'basin', 'oil-separator': 'basin',
    'equalization-basin': 'basin', 'chlorine-contact-tank': 'basin',
    'circular-basin': 'circular-basin', clarifier: 'circular-basin',
    mixer: 'mixer', 'submersible-mixer': 'mixer', scraper: 'scraper',
    'rotary-drum-screen': 'filter', 'sand-filter': 'filter', 'grit-separator': 'tank',
    'distribution-well': 'basin', 'lift-station': 'basin', 'anaerobic-tank': 'basin',
    'anoxic-tank': 'basin', 'sbr-tank': 'basin', 'ozone-contact-tank': 'basin',
    'sludge-thickener': 'circular-basin',
    'oxidation-ditch': 'basin', 'air-flotation': 'basin', 'neutralization-tank': 'basin',
    'deodorization-tower': 'tank', 'peristaltic-pump': 'pump', 'plate-frame-press': 'scraper',
    'bucket-elevator': 'scraper', silo: 'tank', 'gas-holder': 'tank',
    'needle-valve': 'valve', 'plug-valve': 'valve', 'diaphragm-valve': 'valve',
    'angle-valve': 'valve', 'knife-gate-valve': 'valve',
    'motorized-butterfly-valve': 'valve', 'float-valve': 'valve',
    'chemical-dosing-skid': 'tank', 'sludge-dryer': 'tank',
    biofilter: 'filter', 'wet-scrubber': 'filter', 'ro-skid': 'tank',
    'chemical-day-tank': 'tank', 'sludge-hopper': 'tank', 'water-seal-tank': 'tank',
    'sludge-centrifuge': 'scraper', 'plunger-pump': 'pump', 'belt-conveyor': 'scraper',
    // 第九轮：泵 / 压榨 / 空压机 / 阀 / 容器 / 过滤 / 池体共 17 个新增族映射；
    // 6 个仪表与 5 个管件不声明族（没有 equipmentType），保持 undefined。
    'vacuum-pump': 'pump', 'vertical-turbine-pump': 'pump', 'screw-press': 'scraper',
    'piston-compressor': 'blower',
    'three-way-valve': 'valve', 'mud-valve': 'valve', 'back-pressure-valve': 'valve',
    'vacuum-breaker': 'valve',
    'cone-bottom-tank': 'tank', 'gas-liquid-separator': 'tank', 'surge-tank': 'tank',
    'ozone-generator': 'tank',
    softener: 'filter', 'multimedia-filter': 'filter', 'cartridge-filter': 'filter',
    'lamella-clarifier': 'basin', wetland: 'basin',
    // 第十二轮：泵 / 鼓风机 / 筛 / 四种阀 / 三种容器与池体共 12 条；
    // 星型卸料阀、5 个仪表与 6 个管件没有对应族，保持 undefined。
    'slurry-pump': 'pump', 'centrifugal-blower': 'blower', 'vibrating-screen': 'filter',
    'wafer-butterfly-valve': 'valve', 'pressure-sustaining-valve': 'valve',
    'piston-valve': 'valve', 'swing-check-valve': 'valve',
    'methane-holder': 'tank', 'lime-silo': 'tank',
    'flocculation-tank': 'basin', 'solar-dryer': 'basin', 'membrane-module': 'filter',
    // 第十三轮：四种阀 / 四只容器 / 两种生物处理 / 两种池体 / 三种机械共 15 条；
    // 4 个仪表（密度计 / 压力开关 / 阀门定位器 / 称重变送器）与 4 个管件保持 undefined。
    'pressure-vacuum-valve': 'valve', 'steam-trap': 'valve',
    'thermostatic-valve': 'valve', 'butterfly-check-valve': 'valve',
    'flash-tank': 'tank', 'expansion-tank': 'tank',
    'floating-roof-tank': 'tank', 'blowdown-tank': 'tank',
    'trickling-filter': 'filter', 'rotating-biological-contactor': 'filter',
    'septic-tank': 'basin', 'egg-digester': 'basin',
    'cage-mill': 'scraper', 'disc-separator': 'scraper',
    'screw-compressor': 'blower', 'hydraulic-power-pack': 'tank',
    // 第十四轮：四种阀 / 五种容器 / 三种机械 / 三种池体共 15 条；
    // 5 个仪表（水分分析仪 / 腐蚀挂片 / 波纹管压力表 / 明渠流量计）与 2 个管件保持 undefined。
    'eccentric-plug-valve': 'valve', 'pilot-operated-relief-valve': 'valve',
    'double-block-bleed-valve': 'valve', 'butterfly-gate': 'valve',
    'atmospheric-storage-tank': 'tank', 'knock-out-drum': 'tank',
    'degasser-tower': 'tank', 'salt-brine-tank': 'tank', 'dewatering-tank': 'tank',
    'rotary-drum-dryer': 'tank', 'hammer-mill': 'scraper', 'chiller-unit': 'blower',
    'emergency-basin': 'basin', 'sludge-lagoon': 'basin', 'leachate-pond': 'basin',
    // 第十五轮：机械 / 容器 / 池体共 6 条；2 个仪表（电导率变送器 / 余氯分析仪）
    // 与 4 个管件（波纹膨胀节 / 视镜流量计 / 针孔排气阀 / 静电接地跨接）不声明族，保持 undefined。
    'rotary-kiln': 'tank', pelletizer: 'scraper',
    deaerator: 'tank', 'hot-water-tank': 'tank', 'mixing-tank': 'tank',
    'grit-classifier': 'basin',
    // 第十六轮：7 条有族（锅炉 / 板换 / 柱塞泵 / 真空过滤 / 转盘滤池 / 精处理混床 / 次氯酸钠发生器）；
    // 3 个仪表（超声流量计 / 漏氯检测仪 / 水样采集器）与 2 个管件（脉动阻尼器 / 弹簧支架）保持 undefined。
    'steam-boiler': 'tank', 'plate-heat-exchanger': 'heat-exchanger', 'sludge-paste-pump': 'pump',
    'vacuum-filter': 'filter', 'disc-filter': 'filter', 'condensate-polisher': 'filter',
    'hypochlorite-generator': 'tank'
  }
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    assert.equal(symbol.equipmentType, expected[symbol.code], symbol.code)
  }
})

// 端口锚点必须落在图元实际画出来的线上：端口只是坐标，图形才是用户看到的形状。
// 光改坐标不改图形（或改图形忘了同步端口）在缩略图上看不出来，连上管线才暴露成「线接不到设备」。
// 曲线按折线采样后再算距离，避免圆弧中点被当成弦上的点而误判。
const flattenPath = (d) => {
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?\d+(?:\.\d+)?/g) ?? []
  const lines = []
  let i = 0
  let cmd = null
  let cur = [0, 0]
  let start = [0, 0]
  let prevControl = null
  let prevCmd = null
  const num = () => Number(tokens[i++])
  const push = (p) => {
    lines.push([cur, p])
    cur = p
  }
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) {
      cmd = tokens[i++]
      if (/[Zz]/.test(cmd)) {
        if (cur[0] !== start[0] || cur[1] !== start[1]) push(start)
      }
      continue
    }
    switch (cmd) {
      case 'M': {
        cur = [num(), num()]
        start = cur
        cmd = 'L'
        prevControl = null
        break
      }
      case 'L': push([num(), num()]); break
      case 'H': push([num(), cur[1]]); break
      case 'V': push([cur[0], num()]); break
      case 'C': {
        const c1 = [num(), num()]
        const c2 = [num(), num()]
        const end = [num(), num()]
        const from = cur
        for (let k = 1; k <= 16; k++) {
          const t = k / 16
          const u = 1 - t
          lines.push([
            cur,
            [
              u * u * u * from[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * end[0],
              u * u * u * from[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * end[1]
            ]
          ])
          cur = lines[lines.length - 1][1]
        }
        cur = end
        prevControl = c2
        break
      }
      case 'Q': case 'S': {
        const c1 = [num(), num()]
        const end = [num(), num()]
        const from = cur
        for (let k = 1; k <= 16; k++) {
          const t = k / 16
          const u = 1 - t
          lines.push([
            cur,
            [
              u * u * from[0] + 2 * u * t * c1[0] + t * t * end[0],
              u * u * from[1] + 2 * u * t * c1[1] + t * t * end[1]
            ]
          ])
          cur = lines[lines.length - 1][1]
        }
        cur = end
        break
      }
      case 'T': push([num(), num()]); break
      case 'A': {
        const rx = num()
        num()
        num()
        num()
        num()
        const end = [num(), num()]
        // 圆弧只用于圆表头 / 球冠，按椭圆弧采样足够判断端口是否贴在图形上。
        const from = cur
        const cx = (from[0] + end[0]) / 2
        const cy = (from[1] + end[1]) / 2
        for (let k = 1; k <= 16; k++) {
          const t = k / 16
          const a0 = Math.atan2(from[1] - cy, from[0] - cx)
          const a1 = Math.atan2(end[1] - cy, end[0] - cx)
          let delta = a1 - a0
          if (delta > Math.PI) delta -= Math.PI * 2
          if (delta < -Math.PI) delta += Math.PI * 2
          const a = a0 + delta * t
          lines.push([cur, [cx + Math.cos(a) * rx, cy + Math.sin(a) * rx]])
          cur = lines[lines.length - 1][1]
        }
        cur = end
        break
      }
      default: i++
    }
    prevCmd = cmd
  }
  return lines
}

const distanceToSegment = (point, [a, b]) => {
  const vx = b[0] - a[0]
  const vy = b[1] - a[1]
  const len2 = vx * vx + vy * vy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - a[0]) * vx + (point[1] - a[1]) * vy) / len2))
  return Math.hypot(a[0] + vx * t - point[0], a[1] + vy * t - point[1])
}

test('每个端口锚点都贴着画出来的图形，不会出现「线接不到设备」', () => {
  const misses = []
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    const lines = []
    for (const part of symbol.parts) if (typeof part.d === 'string') lines.push(...flattenPath(part.d))
    for (const port of symbol.ports) {
      if (port.mechanical) continue
      const near = Math.min(...lines.map((line) => distanceToSegment([port.x, port.y], line)))
      // 2.5px 容差：实测残差上限 2.0（线宽一半——端口落在管口中轴，描边在外侧），
      // 放到 4px 就会把 3px 量级的真实错位一起放过去。
      if (near > 2.5) misses.push(`${symbol.code}.${port.id}@(${port.x},${port.y}) d=${near.toFixed(1)}`)
    }
  }
  assert.deepEqual(misses, [], `端口锚点偏离图形超过 2.5px：\n${misses.join('\n')}`)
})

test('端口锚点检查能抓到真实错位（负样本）', () => {
  // 把排泥阀的出口从管口中轴挪开 2px，检查必须变红；否则上面那条断言是假绿灯。
  const symbol = INDUSTRIAL_SYMBOLS.find((entry) => entry.code === 'mud-valve')
  const port = symbol.ports.find((entry) => entry.id === 'out')
  const original = port.x
  port.x = original + 6
  const lines = []
  for (const part of symbol.parts) if (typeof part.d === 'string') lines.push(...flattenPath(part.d))
  const near = Math.min(...lines.map((line) => distanceToSegment([port.x, port.y], line)))
  port.x = original
  assert.ok(near > 2.5, `错位后最近距离应超过 2.5px，实际 ${near.toFixed(1)}`)
})

test('端口语义字段被校验并保留，非法值直接拒绝', () => {
  const valid = validateSymbolDefinition({
    ...base,
    ports: [
      { id: 'in', x: 8, y: 64, medium: 'process', direction: 'in' },
      { id: 'out', x: 120, y: 64, medium: 'process', direction: 'out' },
      { id: 'shaft', x: 64, y: 64, mechanical: true }
    ],
    equipmentType: 'pump'
  })
  assert.deepEqual(valid.ports[0], { id: 'in', x: 8, y: 64, medium: 'process', direction: 'in' })
  assert.deepEqual(valid.ports[2], { id: 'shaft', x: 64, y: 64, mechanical: true })
  assert.equal(valid.equipmentType, 'pump')

  // 未声明的端口不能被塞进一个默认 medium（那样推断会从「没数据」变成「假数据」）。
  const plain = validateSymbolDefinition({ ...base, ports: [{ id: 'tap', x: 64, y: 120 }] })
  assert.deepEqual(plain.ports[0], { id: 'tap', x: 64, y: 120 })
  assert.equal(plain.equipmentType, undefined)

  assert.throws(() => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, medium: 'has space' }] }), /介质无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, direction: 'inout' }] }), /方向无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, mechanical: 'yes' }] }), /机械标记无效/)
  // 机械连接与工艺介质互斥：两个都写说明作者没想清楚它到底是哪种口。
  assert.throws(
    () => validateSymbolDefinition({ ...base, ports: [{ id: 'in', x: 8, y: 64, mechanical: true, medium: 'process' }] }),
    /机械连接端口不能同时声明介质或方向/
  )
  assert.throws(() => validateSymbolDefinition({ ...base, equipmentType: 'pipe' }), /设备族无效/)
  assert.throws(() => validateSymbolDefinition({ ...base, equipmentType: 42 }), /设备族无效/)
})
