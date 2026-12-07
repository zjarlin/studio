/**
 * 内置编辑器：单文件、零外部依赖，内网无外网也能用。
 * 正式产品应由宿主换成 Monaco；这里保证「打开就能写、保存就生效」。
 */
export function studioHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>online-coding</title>
<style>
  :root { color-scheme: dark; --bg:#0f1115; --panel:#161922; --line:#232936; --ink:#d7dbe4;
          --dim:#7d879b; --accent:#4d7cff; --ok:#3fbf7f; --warn:#d9a441; --err:#e0606e; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { margin:0; display:flex; font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
         background:var(--bg); color:var(--ink); overflow:hidden; }
  button { font:inherit; background:var(--panel); color:var(--ink); border:1px solid var(--line);
           border-radius:5px; padding:5px 11px; cursor:pointer; }
  button:hover { background:#1e2230; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  button.primary:hover { background:#3f6ae8; }
  button.danger { border-color:#5a2730; color:#e0606e; }
  input, select, textarea { font:inherit; background:#12151d; color:var(--ink);
           border:1px solid var(--line); border-radius:5px; padding:5px 8px; outline:none; }
  input:focus, textarea:focus, select:focus { border-color:var(--accent); }

  /* 左侧 */
  aside { width:250px; flex:none; background:var(--panel); border-right:1px solid var(--line);
          display:flex; flex-direction:column; }
  .brand { padding:12px 14px; border-bottom:1px solid var(--line); font-weight:600; letter-spacing:.02em; }
  .brand small { display:block; font-weight:400; color:var(--dim); font-size:11px; margin-top:2px; }
  .side-actions { padding:9px; display:flex; gap:6px; border-bottom:1px solid var(--line); }
  .side-actions button { flex:1; }
  #list { flex:1; overflow-y:auto; }
  .val { padding:9px 12px; border-bottom:1px solid #1b1f29; cursor:pointer; }
  .val:hover { background:#1b202b; }
  .val.on { background:#1d2740; box-shadow:inset 3px 0 0 var(--accent); }
  .val .row1 { display:flex; align-items:center; gap:6px; }
  .val .nm { font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .val .row2 { color:var(--dim); font-size:11px; margin-top:3px; }
  .pill { font-size:10px; padding:1px 6px; border-radius:99px; border:1px solid var(--line); color:var(--dim); }
  .pill.http { color:#7fa8ff; border-color:#2c3c66; background:#18213a; }
  .pill.cron { color:#d9a441; border-color:#4a3b1c; background:#241d0f; }
  .dot { width:6px; height:6px; border-radius:99px; background:var(--dim); }
  .dot.off { background:#4a4f5c; }
  .dot.on { background:var(--ok); }

  /* 右侧 */
  main { flex:1; display:flex; flex-direction:column; min-width:0; }
  .head { padding:10px 14px; border-bottom:1px solid var(--line); display:flex;
          align-items:center; gap:9px; flex-wrap:wrap; background:var(--panel); }
  .head .name { font-weight:600; font-size:14px; }
  .url { color:var(--dim); font-size:12px; padding:3px 8px; background:#12151d;
         border:1px solid var(--line); border-radius:5px; cursor:pointer; }
  .url:hover { color:#7fa8ff; border-color:#2c3c66; }
  .grow { flex:1; }
  .tabbar { display:flex; gap:2px; padding:0 14px; border-bottom:1px solid var(--line); background:var(--panel); }
  .tab { padding:8px 12px; color:var(--dim); cursor:pointer; border-bottom:2px solid transparent; }
  .tab.on { color:var(--ink); border-bottom-color:var(--accent); }
  .pane { flex:1; display:flex; flex-direction:column; min-height:0; }
  .pane[hidden] { display:none; }
  #code { flex:1; border:0; border-radius:0; resize:none; padding:14px 16px; font-size:13px;
          line-height:1.6; tab-size:2; background:#0d1016; }
  #code:focus { border:0; }
  .hint { color:var(--dim); font-size:12px; }
  .center { display:flex; align-items:center; justify-content:center; height:100%; color:var(--dim); }
  .scroll { overflow:auto; padding:12px 14px; }
  .log { white-space:pre-wrap; word-break:break-word; padding:3px 0; border-bottom:1px solid #161a22; }
  .log .t { color:#5f6878; }
  .log.warn { color:var(--warn); }
  .log.error { color:var(--err); }
  .rev { display:flex; align-items:center; gap:10px; padding:7px 0; border-bottom:1px solid #161a22; }
  .rev .n { width:52px; color:var(--dim); }
  .secret { display:flex; align-items:center; gap:8px; padding:7px 0; border-bottom:1px solid #161a22; }
  .secret .k { width:190px; color:#9fb4e6; }
  .bar { display:flex; gap:7px; align-items:center; padding:9px 14px; border-bottom:1px solid var(--line); }
  .toast { position:fixed; right:18px; bottom:18px; background:#1e2a44; border:1px solid #33456e;
           color:#cfe0ff; padding:9px 14px; border-radius:7px; opacity:0; transition:.18s; pointer-events:none; }
  .toast.show { opacity:1; }
  .toast.bad { background:#381a20; border-color:#6a2c36; color:#ffc9ce; }
</style>
</head>
<body>

<aside>
  <div class="brand">online-coding<small>写 TypeScript · 保存即部署</small></div>
  <div class="side-actions">
    <button class="primary" id="btnNew">+ 新建 val</button>
    <button id="btnRefresh" title="刷新">↻</button>
  </div>
  <div id="list"><div class="center" style="height:auto;padding:24px">加载中…</div></div>
</aside>

<main>
  <div class="head">
    <span class="name" id="hName">未选择</span>
    <span class="pill" id="hTrigger" hidden></span>
    <span class="url" id="hUrl" hidden title="点击复制">—</span>
    <span class="grow"></span>
    <label class="hint"><input type="checkbox" id="hEnabled" style="vertical-align:-2px"> 启用</label>
    <button id="btnRun">▶ 运行</button>
    <select id="hRev" title="历史版本" style="max-width:96px"></select>
    <button id="btnRollback">回滚</button>
    <button class="primary" id="btnSave">保存并部署</button>
    <button class="danger" id="btnDelete">删除</button>
  </div>

  <div class="tabbar" id="tabs">
    <div class="tab on" data-pane="code">代码</div>
    <div class="tab" data-pane="logs">日志</div>
    <div class="tab" data-pane="revs">版本</div>
    <div class="tab" data-pane="secrets">密钥</div>
  </div>

  <div class="pane" id="pane-code">
    <textarea id="code" spellcheck="false" placeholder="左侧新建一个 val 开始"></textarea>
  </div>

  <div class="pane" id="pane-logs" hidden>
    <div class="bar">
      <span class="hint">最近 100 条</span><span class="grow"></span>
      <button id="btnClearLogs">清空视图</button>
    </div>
    <div class="scroll" id="logs"><div class="center">暂无日志</div></div>
  </div>

  <div class="pane" id="pane-revs" hidden>
    <div class="scroll" id="revs"><div class="center">暂无历史</div></div>
  </div>

  <div class="pane" id="pane-secrets" hidden>
    <div class="bar">
      <input id="secKey" placeholder="KEY" style="width:180px">
      <input id="secVal" placeholder="值" style="flex:1;max-width:360px">
      <button class="primary" id="btnAddSecret">添加/更新</button>
      <span class="hint">代码里用 ctx.env.KEY 读取</span>
    </div>
    <div class="scroll" id="secrets"><div class="center">暂无密钥</div></div>
  </div>
</main>

<div class="toast" id="toast"></div>

<script>
const $ = (id) => document.getElementById(id)
let current = null
let dirty = false

function toast(msg, bad) {
  const el = $('toast')
  el.textContent = msg
  el.className = 'toast show' + (bad ? ' bad' : '')
  clearTimeout(el._t)
  el._t = setTimeout(() => { el.className = 'toast' }, 2200)
}

async function api(path, options) {
  const res = await fetch('/api' + path, options)
  const text = await res.text()
  let body = text
  try { body = JSON.parse(text) } catch (e) {}
  if (!res.ok) throw new Error((body && body.error && body.error.message) || res.status + ' ' + text)
  return body
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]))

function valUrl(id) {
  return location.origin + '/v/' + id
}

async function loadList() {
  const vals = await api('/vals')
  const box = $('list')
  if (!vals.length) {
    box.innerHTML = '<div class="center" style="height:auto;padding:28px">还没有 val<br>点上面新建一个</div>'
    return
  }
  box.innerHTML = vals.map((v) =>
    '<div class="val' + (current && current.id === v.id ? ' on' : '') + '" data-id="' + esc(v.id) + '">' +
      '<div class="row1">' +
        '<span class="dot ' + (v.enabled ? 'on' : 'off') + '"></span>' +
        '<span class="nm">' + esc(v.name) + '</span>' +
        '<span class="grow"></span>' +
        '<span class="pill ' + v.trigger + '">' + v.trigger + '</span>' +
      '</div>' +
      '<div class="row2">' + esc(v.id) + ' · v' + v.revision +
        (v.trigger === 'cron' && v.schedule ? ' · ' + esc(v.schedule) : '') +
      '</div>' +
    '</div>').join('')
  box.querySelectorAll('.val').forEach((el) => {
    el.onclick = () => open(el.dataset.id)
  })
}

async function open(id) {
  if (dirty && !confirm('有未保存的改动，确定丢弃？')) return
  const v = await api('/vals/' + id)
  current = v
  dirty = false
  $('hName').textContent = v.name
  $('hTrigger').hidden = false
  $('hTrigger').textContent = v.trigger
  $('hTrigger').className = 'pill ' + v.trigger
  $('hUrl').hidden = v.trigger !== 'http'
  $('hUrl').textContent = v.trigger === 'http' ? valUrl(v.id) : ''
  $('hEnabled').checked = v.enabled
  $('code').value = v.code
  $('code').disabled = false
  await Promise.all([loadList(), loadRevs(), loadLogs(), loadSecrets()])
}

async function loadRevs() {
  if (!current) return
  const revs = await api('/vals/' + current.id + '/revisions')
  $('hRev').innerHTML = revs.map((r) =>
    '<option value="' + r.revision + '"' + (r.revision === current.revision ? ' selected' : '') + '>v' + r.revision + '</option>').join('')
  $('revs').innerHTML = revs.map((r) =>
    '<div class="rev"><span class="n">v' + r.revision + '</span>' +
    '<span class="hint">' + new Date(r.createdAt).toLocaleString() + '</span>' +
    (r.revision === current.revision ? '<span class="pill">当前</span>' : '') +
    '</div>').join('') || '<div class="center">暂无历史</div>'
}

async function loadLogs() {
  if (!current) return
  const rows = await api('/vals/' + current.id + '/logs?limit=100')
  $('logs').innerHTML = rows.slice().reverse().map((r) =>
    '<div class="log ' + r.level + '"><span class="t">' +
    new Date(r.at).toLocaleTimeString() + '</span>  ' + esc(r.message) + '</div>').join('')
    || '<div class="center">暂无日志</div>'
}

async function loadSecrets() {
  if (!current) return
  const { keys } = await api('/vals/' + current.id + '/secrets')
  $('secrets').innerHTML = keys.map((k) =>
    '<div class="secret"><span class="k">' + esc(k) + '</span>' +
    '<span class="hint">••••••••（已设置）</span><span class="grow" style="flex:1"></span>' +
    '<button data-del="' + esc(k) + '">删除</button></div>').join('')
    || '<div class="center">暂无密钥</div>'
  $('secrets').querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      await api('/vals/' + current.id + '/secrets/' + encodeURIComponent(b.dataset.del), { method: 'DELETE' })
      await loadSecrets()
      toast('已删除密钥')
    }
  })
}

$('btnRefresh').onclick = () => { loadList(); if (current) open(current.id) }

$('btnNew').onclick = async () => {
  const id = (prompt('id（将成为 URL 的一部分，小写字母/数字/短横线）') || '').trim()
  if (!id) return
  const trigger = (prompt('触发方式：http 或 cron', 'http') || 'http').trim() === 'cron' ? 'cron' : 'http'
  const schedule = trigger === 'cron'
    ? (prompt('执行计划（例如 */5 * * * *、@hourly、@every 60）', '@hourly') || '@hourly').trim()
    : undefined
  try {
    const created = await api('/vals', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, name: id, trigger, schedule }),
    })
    dirty = false
    await loadList()
    await open(created.id)
    toast('已创建，改完点保存')
  } catch (e) { toast(e.message, true) }
}

$('btnSave').onclick = async () => {
  if (!current) return toast('先选一个 val', true)
  try {
    const v = await api('/vals/' + current.id, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        code: $('code').value,
        enabled: $('hEnabled').checked,
        schedule: current.trigger === 'cron' ? (current.schedule || '@hourly') : undefined,
      }),
    })
    current = v
    dirty = false
    await open(current.id)
    toast('已部署 v' + v.revision)
  } catch (e) { toast(e.message, true) }
}

$('btnRun').onclick = async () => {
  if (!current) return
  try {
    const r = await api('/vals/' + current.id + '/run', { method: 'POST' })
    toast('运行完成 ' + r.status)
    await loadLogs()
  } catch (e) {
    toast(e.message, true)
    await loadLogs()
  }
}

$('btnRollback').onclick = async () => {
  if (!current) return
  const rev = Number($('hRev').value)
  if (!rev) return
  if (!confirm('把 v' + rev + ' 的代码重新发布成新版本？')) return
  try {
    await api('/vals/' + current.id + '/rollback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revision: rev }),
    })
    await open(current.id)
    toast('已回滚')
  } catch (e) { toast(e.message, true) }
}

$('btnDelete').onclick = async () => {
  if (!current) return
  if (!confirm('删除 ' + current.id + '？代码、日志、密钥都会一起删掉。')) return
  try {
    await api('/vals/' + current.id, { method: 'DELETE' })
    current = null
    dirty = false
    $('hName').textContent = '未选择'
    $('hTrigger').hidden = true
    $('hUrl').hidden = true
    $('code').value = ''
    $('code').disabled = true
    await loadList()
    toast('已删除')
  } catch (e) { toast(e.message, true) }
}

$('hEnabled').onchange = async () => {
  if (!current) return
  try {
    await api('/vals/' + current.id, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: $('hEnabled').checked }),
    })
    await loadList()
    toast($('hEnabled').checked ? '已启用' : '已停用')
  } catch (e) { toast(e.message, true) }
}

$('hUrl').onclick = async () => {
  if (!current) return
  try {
    await navigator.clipboard.writeText(valUrl(current.id))
    toast('已复制 URL')
  } catch (e) { toast(valUrl(current.id)) }
}

$('btnAddSecret').onclick = async () => {
  if (!current) return
  const key = $('secKey').value.trim()
  const value = $('secVal').value
  if (!key) return toast('先填 KEY', true)
  try {
    await api('/vals/' + current.id + '/secrets', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, value }),
    })
    $('secKey').value = ''
    $('secVal').value = ''
    await loadSecrets()
    toast('已保存密钥')
  } catch (e) { toast(e.message, true) }
}

$('btnClearLogs').onclick = () => { $('logs').innerHTML = '<div class="center">已清空视图</div>' }

document.querySelectorAll('.tab').forEach((tab) => {
  tab.onclick = () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('on'))
    tab.classList.add('on')
    const name = tab.dataset.pane
    for (const pane of ['code', 'logs', 'revs', 'secrets']) {
      $('pane-' + pane).hidden = pane !== name
    }
    if (name === 'logs') loadLogs()
    if (name === 'revs') loadRevs()
    if (name === 'secrets') loadSecrets()
  }
})

$('code').oninput = () => { dirty = true }
$('code').onkeydown = (e) => {
  if (e.key === 'Tab') {
    e.preventDefault()
    const el = e.target
    el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end')
    dirty = true
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault()
    $('btnSave').click()
  }
}

loadList()
setInterval(() => { if (current && !$('pane-logs').hidden) loadLogs() }, 3000)
</script>
</body>
</html>`
}
