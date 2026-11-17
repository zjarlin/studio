#!/usr/bin/env node
/**
 * 全库图元体检：**库层**（四批 578 条一起看）而不是「某一批」。
 *
 * 与另外几条脚本的分工：
 *   - `audit-batch-fixture.mjs --batch N`：判「这一批的顺序/名称/校验器/撞码」；
 *   - `check-seed-migrations.mjs`：判「迁移字面量能否独立复算」；
 *   - `audit-batch-canvas-export.mjs --batch N`：判「这一批放进画布会不会坏」；
 *   - **本条**：判「把四批当一个库来用时，有没有跨批撞车、有没有画到画布外面的、有没有互相抄图」。
 *
 * 判据（任何一条红即 EXIT 1）：
 *   1. 每条都过生产侧 `validateSymbolDefinition`（协议校验器，不是另写一份规则）；
 *   2. `code` 全库唯一（撞码会让迁移的幂等守卫静默丢掉新图元）；
 *   3. **跨条几何指纹**：把每条的 `d` 集合排序后做全库指纹。命中指纹时再比文本签名 ——
 *      文本也不同 ⇒ 同壳体不同位号（ISA-5.1 分析仪惯例），只记 `sameGeometry`；
 *      文本也相同 ⇒ 真抄图，算红；壳体相同但位号基线不一致 ⇒ `text-baseline-drift`，算红；
 *   4. **条内重复部件**：同一 `d` + 同一 `fill`/`stroke`/`strokeWidth` 在一次图元里出现两次以上
 *      （叠画两遍既浪费字节，也让「改了一处、另一处没改」成为可能）；
 *   5. 色标只用 `catalog.mjs` 的 `paletteKeys`（越界 token 落库后是静默不显示）；
 *   6. 端口坐标 100% 落在自身 `width×height` 内；
 *   7. **几何包围盒**：真实 Chrome 用 `getBBox()` 量每条的**纯几何**（不含描边）并集，
 *      不许画出画布。描边另算：SVG 描边以路径为轴居中画，天生往外半个线宽，
 *      管道画到画布边、端口就在 x=8 时外侧必然多出半个描边 —— 那是制图惯例，
 *      记进 `strokeBleed` 留证但**不判红**。两者混判会得到「一批图元全越界」的假红。
 *      另判「不是空白」（墨迹有面积）与「不是几乎空白」（覆盖率 ≥ 1%）。
 *
 * 另有两条「不是几何、但同样让工坊没法用」的判据：撞 code（第 2 条）与**同分类同名**
 * （`name-dup`，见下）—— 后者不判红于「同名不同分类」，因为那可以是不同设备族的不同画法。
 *
 * 第 5/6 条在生产校验器里已有同名守卫（`paletteKeys` / `finite(x,0,width)`），所以它们
 * 在正常输入链上会被校验器先拦下、本脚本的独立判定走不到 —— 留着是为了「校验器被放宽时
 * 仍然有人盯着」，属于纵深防御，不是死代码。负样本自证见 `audit-symbol-library-selftest.mjs`。
 *
 * 用法（仓库根，本机可跑，不连库、不装依赖）：
 *   node studio/scripts/scada-symbols/audit-symbol-library.mjs
 *   CHROME_PATH=/usr/bin/chromium node studio/scripts/scada-symbols/audit-symbol-library.mjs
 *   SYMBOL_FIXTURE_DIR=/tmp/neg SYMBOL_OUT_DIR=/tmp/neg-out node …/audit-symbol-library.mjs   # 负样本自证
 * 产物：artifacts/symbols-batch<N>/… 之外统一写 artifacts/symbol-library/audit-<本地日期>.json
 * 退出码：0 无新增问题 / 1 有新增问题（逐条打印在 problems 里）。
 *
 * **已知问题台账（KNOWN_ISSUES）**：批 1/批 2 的迁移已上线且 `flyway_schema_history` 在册，
 * 按本仓纪律不可回改，所以它们带来的缺陷只能「记录 + 等修订批次」，不能靠改夹具假装修好
 * （改夹具会让 `check-seed-migrations` 立刻变红，那才是真正的漂移）。
 * 台账条目必须带 `match`（命中该 finding 消息里的片段）与处置结论；
 * **一旦某条不再复现，本脚本会报 `stale-baseline` 并要求把它删掉** —— 台账不许长毛。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const repoRoot = resolve(studioRoot, '..')
// 两个环境变量只为「负样本自证」而存在：把夹具换成故意画错的一份，确认判定真的会红。
// 不设时永远指向仓库内真夹具与固定证据目录，CI 与日常使用不需要碰它们。
const FIXTURE_DIR = process.env.SYMBOL_FIXTURE_DIR
  ? resolve(process.env.SYMBOL_FIXTURE_DIR)
  : resolve(studioRoot, 'packages/common/canvas-kernel/src/catalog/fixtures')
const OUT_DIR = process.env.SYMBOL_OUT_DIR
  ? resolve(process.env.SYMBOL_OUT_DIR)
  : resolve(repoRoot, 'artifacts/symbol-library')

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const { validateSymbolDefinition } = await import(
  resolve(studioRoot, 'packages/common/canvas-kernel/src/catalog/catalog.mjs')
)

/** 与 catalog.mjs 的 `paletteKeys` 同一份名单；这里只是读出来做越界检查，不另立标准。 */
const PALETTE = new Set(['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm'])
const STROKE_MAX = 32

/** 本地日期 `YYYYMMDD`：`toISOString()` 是 UTC，本地 06:xx 会写成前一天，证据文件名对不上当天。 */
const localDay = (date = new Date()) =>
  `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`

/**
 * 已知问题台账：**只收「迁移已应用、按纪律不能回改」的历史缺陷**，不收「懒得修」。
 * 每条都要有 `rule`（哪条判据）、`match`（消息里的特征片段，防止把「同类但更严重」的新问题吞掉）
 * 与 `disposition`（处置结论，写清「要不要修 / 怎么修」）。
 */
const KNOWN_ISSUES = [
  {
    where: 'batch1/orp-meter',
    rule: 'text-baseline-drift',
    match: 'pH',
    disposition: '待修（修订批次，只调 y）',
    note: 'ORP 计与 pH 计共用同一个分析仪表壳（ISA-5.1 惯例：分析仪都是同一个圈，靠位号区分），所以「几何相同」本身不是缺陷；真缺陷是两者的位号基线差了 1px（pH y=68 / ORP y=67），排版不齐。批 1 迁移 V20261117_010000 已应用，只能新开修订批次 UPDATE 该条 content 把 y 改成 68。'
  },
  {
    where: 'batch4/multi-disc-screw-press',
    rule: 'name-dup',
    match: '叠螺脱水机',
    disposition: '待修（修订批次，改批 4 名字）',
    note: '批 2 的 screw-press-dewatering 与批 4 的 multi-disc-screw-press 同名「叠螺脱水机」且同分类 machines。两者画法不同（16 部件螺杆挤压 vs 8 部件多盘），不是重复条目，是批 4 起名时撞了既有名字。批 4 迁移 V20261119_010000 已应用，只能新开修订批次把批 4 那条改名为「多盘式叠螺脱水机」。'
  },
  {
    where: 'batch2/fine-bubble-aeration',
    rule: 'part-dup',
    match: 's1 与 s3',
    disposition: '不修（无视觉后果）',
    note: 's3 与 s1 同 d / 同配色 / 同线宽，叠画两遍；后画的完全覆盖前画的，像素级幂等。批 2 迁移 V20261118_010000 已应用，为一个字节都不影响渲染的重复部件开修订批次不划算。'
  },
]

/** 全部 finding 先收在这里，最后一步才与台账对账分成 problems / known。 */
const findings = []
const fail = (where, message, rule) => findings.push({ where, rule, message })

// 1) 读夹具：文件名排序即批次顺序，`industrial-symbols.json` 是批 1（无批次后缀）。
const files = readdirSync(FIXTURE_DIR)
  .filter((file) => /^industrial-symbols(-batch\d+)?\.json$/.test(file))
  .sort((a, b) => {
    const num = (name) => Number(name.match(/-batch(\d+)\.json$/)?.[1] ?? 1)
    return num(a) - num(b)
  })
if (!files.length) {
  console.error(`没有找到任何图元夹具：${FIXTURE_DIR}`)
  process.exit(2)
}

const entries = []
for (const file of files) {
  const parsed = JSON.parse(readFileSync(resolve(FIXTURE_DIR, file), 'utf8'))
  const list = Array.isArray(parsed) ? parsed : (parsed.symbols ?? Object.values(parsed).find(Array.isArray))
  if (!Array.isArray(list)) {
    fail(file, '夹具既不是数组，也没有一个数组字段', 'fixture-shape')
    continue
  }
  const batch = `batch${file.match(/-batch(\d+)\.json$/)?.[1] ?? 1}`
  for (const raw of list) entries.push({ file, batch, raw })
}

// 2) 逐条过生产校验器，并收集结构层的判据
const seenCode = new Map()
const nameByCategory = new Map()
const fingerprint = new Map()
const rows = []
/** 几何相同但位号不同：设计惯例，只进报告，不算红。 */
const sameGeometry = []
for (const { file, batch, raw } of entries) {
  const where = `${batch}/${raw.code ?? '(无 code)'}`
  let def
  try {
    def = validateSymbolDefinition(raw)
  } catch (error) {
    fail(where, `没过生产校验器：${error.message}`, 'validate')
    continue
  }
  if (!def.name?.trim()) fail(where, '缺名称', 'name')
  if (seenCode.has(def.code)) fail(where, `code 与 ${seenCode.get(def.code)} 重复`, 'code-dup')
  else seenCode.set(def.code, `${batch}`)

  // 条内重复部件：同 d + 同配色 + 同线宽出现两次以上
  const partKey = new Map()
  let maxStroke = 0
  for (const part of def.parts) {
    if (part.image !== undefined) continue
    if (part.text !== undefined) {
      if (!PALETTE.has(part.fill)) fail(where, `文本 fill 色标越界：${part.fill}`, 'palette')
      continue
    }
    if (!PALETTE.has(part.fill)) fail(where, `fill 色标越界：${part.fill}`, 'palette')
    if (!PALETTE.has(part.stroke)) fail(where, `stroke 色标越界：${part.stroke}`, 'palette')
    if (part.strokeWidth > STROKE_MAX) fail(where, `strokeWidth 越界：${part.strokeWidth}`, 'stroke-limit')
    if (part.stroke !== 'none') maxStroke = Math.max(maxStroke, part.strokeWidth)
    const key = `${part.d}|${part.fill}|${part.stroke}|${part.strokeWidth}`
    if (partKey.has(key)) fail(where, `部件 ${partKey.get(key)} 与 ${part.id} 完全重复（同 d / 同配色 / 同线宽）`, 'part-dup')
    else partKey.set(key, part.id)
  }

  // 跨条几何指纹：只看几何（d），与配色无关 —— 换配色不算重新画过。
  // 但「同一壳体 + 不同位号」是仪表制图的正当惯例（pH 计与 ORP 计较的就是圈里那行字），
  // 所以命中几何指纹后再比一次**文本签名**：文本也不同 ⇒ 只记 info（设计如此）；
  // 文本也相同 ⇒ 真抄图（复制粘贴忘改），算红。
  const geo = def.parts
    .filter((part) => part.d !== undefined)
    .map((part) => part.d)
    .sort()
    .join('|')
  const textSig = def.parts
    .filter((part) => part.text !== undefined)
    .map((part) => `${part.text}@${part.x},${part.y}/${part.fontSize}`)
    .sort()
    .join('|')
  if (geo) {
    // 一个几何可能对应多条（pH / ORP / DO 共用分析仪壳体），所以指纹表存**列表**而不是单值：
    // 只留第一条的话，「A、B、C 三条同壳体，A 先入表」之后的 C 就永远只跟 A 比，
    // 于是「B 与 C 完全一样」这种真抄图会被同壳体位号差异掩盖过去（本条判据自己踩过这个坑）。
    const group = fingerprint.get(geo)
    if (group) {
      const identical = group.find((prior) => prior.textSig === textSig)
      if (identical) {
        fail(where, `几何与 ${identical.where} 完全相同且位号也相同（跨条抄图）`, 'geometry-dup')
      } else {
        // 同一壳体 + 不同位号：仪表/设备的正当制图惯例（ISA-5.1 的分析仪都是同一个圈），
        // 不是缺陷。但若位号基线彼此不一致（同一字号、同样字数的标签 y 却不同），
        // 那是排版没对齐 —— 记成 text-baseline-drift，要人工看一眼。
        sameGeometry.push({ where, twins: group.map((prior) => prior.where), text: textSig })
        const baselineOf = (sig) => Number(sig.match(/@[\d.]+,([\d.]+)/)?.[1])
        const mine = baselineOf(textSig)
        for (const prior of group) {
          const theirs = baselineOf(prior.textSig)
          if (Number.isFinite(mine) && Number.isFinite(theirs) && mine !== theirs) {
            fail(
              where,
              `与 ${prior.where} 同壳体但位号基线不同（y=${mine} vs ${theirs}）：${textSig} vs ${prior.textSig}`,
              'text-baseline-drift'
            )
            break
          }
        }
      }
      group.push({ where, textSig })
    } else {
      fingerprint.set(geo, [{ where, textSig }])
    }
  }

  for (const port of def.ports) {
    if (port.x < 0 || port.y < 0 || port.x > def.width || port.y > def.height) {
      fail(where, `端口 ${port.id} 在 (${port.x}, ${port.y}) 越出 ${def.width}x${def.height}`, 'port-bounds')
    }
  }

  // 同名同分类：工坊列表按分类分组显示，两张卡片名字一字不差时用户无从选择 ——
  // 这是「编辑漏改名」，与「同名不同分类」（转鼓真空过滤机 = 处理设备 / 机械设备两种画法）
  // 性质不同，后者可以是设计如此。
  const nameKey = `${def.category}|${def.name}`
  if (nameByCategory.has(nameKey)) {
    fail(
      where,
      `名称「${def.name}」在分类 ${def.category} 里与 ${nameByCategory.get(nameKey)} 重名（同分类同名无法在工坊里区分）`,
      'name-dup'
    )
  } else {
    nameByCategory.set(nameKey, where)
  }

  rows.push({
    batch,
    file,
    code: def.code,
    name: def.name,
    category: def.category,
    width: def.width,
    height: def.height,
    parts: def.parts.length,
    paths: def.parts.filter((part) => part.d !== undefined).length,
    texts: def.parts.filter((part) => part.text !== undefined).length,
    images: def.parts.filter((part) => part.image !== undefined).length,
    ports: def.ports.length,
    maxStroke,
    equipmentType: def.equipmentType ?? null,
    definition: def
  })
}

// 3) 真实 Chrome 量墨迹：`getBBox()` 不含描边，按 `strokeWidth/2` 外扩后才代表肉眼看到的范围
const TOLERANCE = 0.5
const SIDE_NAME = { left: '左', top: '上', right: '右', bottom: '下' }
/** 「描边溢出在允许量内」的记录：不是问题，但要在报告里留证，免得下次有人以为是漏判。 */
const strokeBleed = []
if (!existsSync(CHROME)) {
  fail('chrome', `找不到 Chrome：${CHROME}（可用 CHROME_PATH 指定；包围盒证据不能省）`, 'chrome')
} else if (rows.length) {
  const payload = rows.map((row) => ({
    code: row.code,
    width: row.width,
    height: row.height,
    parts: row.definition.parts
  }))
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#0f1b28}
svg{display:block;overflow:visible}
</style></head><body><pre id="out">pending</pre><script>
const parts = ${JSON.stringify(payload)};
const NS = 'http://www.w3.org/2000/svg';
const host = document.createElement('div');
document.body.appendChild(host);
const result = [];
for (const symbol of parts) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + symbol.width + ' ' + symbol.height);
  svg.setAttribute('width', String(symbol.width));
  svg.setAttribute('height', String(symbol.height));
  // 必须挂进文档再量：游离的 <svg> 里 getBBox() 拿不到真实排版（会返回 0）
  host.appendChild(svg);
  // 逐个部件量：getBBox() 返的是路径几何、不含描边，而 SVG 描边是以路径为轴居中画
  // （向外、向内各一半）。所以必须按每个部件自己的 strokeWidth/2 外扩后再求并集 ——
  // 用整条图元的「最大线宽」去外扩整体 bbox 会把细线贴边误判成溢出（批 3 的三条弯头就是这样）。
  let box = null
  let rawBox = null
  for (const part of symbol.parts) {
    let el
    if (part.d !== undefined) {
      el = document.createElementNS(NS, 'path');
      el.setAttribute('d', part.d);
      el.setAttribute('fill', part.fill === 'none' ? 'none' : '#7dd3fc');
      el.setAttribute('stroke', part.stroke === 'none' ? 'none' : '#e2e8f0');
      el.setAttribute('stroke-width', String(part.strokeWidth));
    } else if (part.text !== undefined) {
      // 生产渲染是 text-anchor=middle + sans-serif（scene-core.mjs），默认的 start 会把 bbox 判宽
      el = document.createElementNS(NS, 'text');
      el.setAttribute('x', String(part.x));
      el.setAttribute('y', String(part.y));
      el.setAttribute('font-size', String(part.fontSize));
      el.setAttribute('text-anchor', 'middle');
      el.setAttribute('font-family', 'sans-serif');
      el.setAttribute('fill', '#e2e8f0');
      el.textContent = part.text;
    } else {
      continue;
    }
    svg.appendChild(el);
    let local
    try { local = el.getBBox(); } catch (error) { local = null; }
    if (local) {
      const pad = part.d !== undefined && part.stroke !== 'none' ? part.strokeWidth / 2 : 0;
      const l = local.x - pad, t = local.y - pad;
      const r = local.x + local.width + pad, b = local.y + local.height + pad;
      box = box
        ? { x: Math.min(box.x, l), y: Math.min(box.y, t), x2: Math.max(box.x2, r), y2: Math.max(box.y2, b) }
        : { x: l, y: t, x2: r, y2: b };
      // 同时留一份「纯路径/字形、不含描边」的并集：溢出到底来自几何画到界外，
      // 还是只来自「粗描边以路径为轴居中」的半个线宽，靠这两个框相减才分得清。
      const raw = { x: local.x, y: local.y, x2: local.x + local.width, y2: local.y + local.height };
      rawBox = rawBox
        ? { x: Math.min(rawBox.x, raw.x), y: Math.min(rawBox.y, raw.y), x2: Math.max(rawBox.x2, raw.x2), y2: Math.max(rawBox.y2, raw.y2) }
        : raw;
    }
    svg.removeChild(el);
  }
  const flatten = (b) => (b ? { x: b.x, y: b.y, w: b.x2 - b.x, h: b.y2 - b.y } : null);
  result.push({ code: symbol.code, box: flatten(box), pathBox: flatten(rawBox) });
  host.removeChild(svg);
}
document.getElementById('out').textContent = JSON.stringify(result);
</script></body></html>`

  mkdirSync(OUT_DIR, { recursive: true })
  const htmlPath = resolve(OUT_DIR, 'tmp-bbox.html')
  writeFileSync(htmlPath, html)
  let dumped = ''
  try {
    dumped = execFileSync(
      CHROME,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--virtual-time-budget=3000',
        '--dump-dom',
        `file://${htmlPath}`
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }
    )
  } catch (error) {
    fail('chrome', `--dump-dom 失败：${String(error.message).slice(0, 200)}`, 'chrome')
  }
  const match = dumped.match(/<pre id="out">([\s\S]*?)<\/pre>/)
  if (!match) {
    fail('chrome', '没能从 --dump-dom 输出里取回 <pre id="out">（脚本没跑完？）', 'chrome')
  } else {
    const boxes = JSON.parse(
      match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    )
    const byCode = new Map(boxes.map((entry) => [entry.code, entry]))
    for (const row of rows) {
      const measured = byCode.get(row.code)
      if (!measured?.box) {
        fail(`${row.batch}/${row.code}`, '浏览器没返回包围盒', 'bbox-missing')
        continue
      }
      const box = measured.box
      const pathBox = measured.pathBox ?? measured.box
      if (box.w <= 0 && box.h <= 0) {
        fail(`${row.batch}/${row.code}`, '墨迹面积为零（渲染不出东西）', 'ink-empty')
        continue
      }
      // 判据只有一条：**几何**（路径本身 + 字形）不许画出画布。
      // 描边不算「几何」—— SVG 的描边以路径为轴居中画，天生往外多出半个线宽；
      // 管道画到 x=8、端口就在画布边上，外侧那半个描边是制图惯例而非错误。
      // 所以：pathBox（浏览器逐部件量出的纯几何并集）越界 ⇒ 红；
      //       inkBox（再按各自 strokeWidth/2 外扩）越界但 pathBox 没越 ⇒ 只记 bleed 留证。
      // 反过来，把两者混成一判就会得到「一批图元全越界」的假红，进而催生白名单 —— 那才是漏判源头。
      const spanOf = (b) => ({
        left: -b.x,
        top: -b.y,
        right: b.x + b.w - row.width,
        bottom: b.y + b.h - row.height
      })
      const describe = (span) =>
        Object.entries(span)
          .filter(([, value]) => value > TOLERANCE)
          .map(([side, value]) => `${SIDE_NAME[side]} +${value.toFixed(2)}`)
      const geometryOff = describe(spanOf(pathBox))
      const inkOff = describe(spanOf(box))
      row.ink = {
        box: { x: +box.x.toFixed(2), y: +box.y.toFixed(2), w: +box.w.toFixed(2), h: +box.h.toFixed(2) },
        pathBox: {
          x: +pathBox.x.toFixed(2),
          y: +pathBox.y.toFixed(2),
          w: +pathBox.w.toFixed(2),
          h: +pathBox.h.toFixed(2)
        },
        strokeBleed: inkOff.length ? inkOff.join(' / ') : null
      }
      if (geometryOff.length) {
        fail(
          `${row.batch}/${row.code}`,
          `几何越出 ${row.width}x${row.height} 画布：${geometryOff.join(' / ')}（描边另计：${inkOff.join(' / ') || '无'}）`,
          'geometry-bounds'
        )
      } else if (inkOff.length) {
        strokeBleed.push({ where: `${row.batch}/${row.code}`, bleed: inkOff.join(' / '), maxStroke: row.maxStroke })
      }
      const coverage = (box.w * box.h) / (row.width * row.height)
      row.coverage = +coverage.toFixed(4)
      if (coverage < 0.01) fail(`${row.batch}/${row.code}`, `墨迹只占 ${(coverage * 100).toFixed(2)}%，几乎是空的`, 'ink-coverage')
    }
  }
}

// 4) 落报告（证据层产物，不入库）
const byCategory = {}
const byBatch = {}
for (const row of rows) {
  byBatch[row.batch] = (byBatch[row.batch] ?? 0) + 1
  byCategory[row.category] = (byCategory[row.category] ?? 0) + 1
}
// 同名不同 code：不是错误（同名可以是不同设备的通用叫法），但要在报告里点名，
// 否则工坊里出现两张同名卡片时没人能第一时间判断是「设计如此」还是「复制粘贴忘改名」。
const byName = new Map()
for (const row of rows) {
  if (!byName.has(row.name)) byName.set(row.name, [])
  byName.get(row.name).push(`${row.batch}/${row.code}`)
}
const sameName = [...byName.entries()].filter(([, list]) => list.length > 1).map(([name, list]) => ({ name, symbols: list }))

/**
 * 台账对账：finding 命中某条台账（同 where + 同 rule + 消息含 match）⇒ 记为 known，
 * 不算问题；没命中任何台账 ⇒ 新增问题，算红。
 * 台账条目本轮没被命中 ⇒ `stale-baseline`（问题自己好了，或 match 写错了）—— 也要人看一眼，
 * 否则台账会一直挂着早已修好的条目，下次真出问题时被当成「已知」放过去。
 */
const hit = new Set()
const known = []
const problems = []
for (const finding of findings) {
  const index = KNOWN_ISSUES.findIndex(
    (entry) =>
      entry.where === finding.where &&
      entry.rule === finding.rule &&
      finding.message.includes(entry.match)
  )
  if (index >= 0) {
    hit.add(index)
    known.push({
      ...finding,
      disposition: KNOWN_ISSUES[index].disposition,
      note: KNOWN_ISSUES[index].note
    })
  } else {
    problems.push({ ...finding })
  }
}
// 台账对账只对「仓库内的真夹具」有意义：换了夹具目录（负样本自证）时，
// 每条已知问题当然都不在，那不是「修好了」，不能因此报 stale。
const auditBaseline = !process.env.SYMBOL_FIXTURE_DIR
const staleBaseline = auditBaseline
  ? KNOWN_ISSUES.filter((_, index) => !hit.has(index)).map((entry) => ({
      where: entry.where,
      rule: 'stale-baseline',
      message: `台账条目未复现（match "${entry.match}"），若已修复请从 KNOWN_ISSUES 删除`
    }))
  : []
problems.push(...staleBaseline)

const report = {
  at: new Date().toISOString(),
  fixtures: files,
  total: rows.length,
  byBatch,
  byCategory,
  parts: rows.reduce((sum, row) => sum + row.parts, 0),
  paths: rows.reduce((sum, row) => sum + row.paths, 0),
  texts: rows.reduce((sum, row) => sum + row.texts, 0),
  images: rows.reduce((sum, row) => sum + row.images, 0),
  ports: rows.reduce((sum, row) => sum + row.ports, 0),
  equipmentTypes: rows.filter((row) => row.equipmentType).length,
  sameName,
  /** 同壳体不同位号：设计惯例，不是缺陷；单独列出便于人工确认「确实只是换了位号」。 */
  sameGeometry,
  /** 描边溢出但在「不超过自身最粗描边半径」的允许量内：制图惯例，留证不判红。 */
  strokeBleed,
  problems,
  known,
  staleBaseline,
  verdict: problems.length ? 'FAIL' : 'PASS',
  rows: rows.map(({ definition, ...rest }) => rest)
}
writeFileSync(resolve(OUT_DIR, `audit-${localDay()}.json`), JSON.stringify(report, null, 1) + '\n')

console.log(
  JSON.stringify({
    total: report.total,
    byBatch,
    parts: report.parts,
    paths: report.paths,
    texts: report.texts,
    ports: report.ports,
    equipmentTypes: report.equipmentTypes,
    sameName: sameName.map((entry) => `${entry.name}: ${entry.symbols.join(' / ')}`),
    known: known.length,
    sameGeometry: sameGeometry.length,
    strokeBleed: strokeBleed.length,
    problems: problems.length,
    staleBaseline: staleBaseline.length,
    verdict: report.verdict
  })
)
for (const entry of known) console.log(`  ○ 已知 ${entry.where} [${entry.rule}] ${entry.disposition}`)
if (problems.length) {
  for (const problem of problems.slice(0, 40)) console.error(`  ✗ ${problem.where} [${problem.rule}] ${problem.message}`)
  if (problems.length > 40) console.error(`  … 另有 ${problems.length - 40} 条`)
  process.exit(1)
}
