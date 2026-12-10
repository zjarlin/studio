// 把一条 vscode://zjarlin.zj-opener/open?root=…&file=…&line=…&column=…[&remote=…]
// 翻译成「把工程设为工作区根 + 定位到行列」的一次动作。
//
// 为什么需要它：VS Code 自带的 `vscode://file/<文件>:行:列` 只会把文件塞进窗口，
// 不会把仓库设成工作区根（这台电脑上没有该工程的窗口时，会开一个空白工作区，
// 资源管理器显示「无打开的文件夹」）。而浏览器一次用户手势只允许拉起**一次**
// 外部协议，所以「先开工程、再开文件」两步必然被拦。唯一可行的是让一个协议
// 处理器在**一次**调用里做完两件事——就是本扩展。
//
// 实现要点（均已实测）：
// - globalState 存 pending：开工程后当前窗口会被新窗口顶替，定位必须在**新窗口**做；
// - `vscode.openFolder(uri, { forceNewWindow: true })`：不加这个选项会顶掉用户当前工程；
// - `updateWorkspaceFolders()` 会触发窗口 reload，不能用来「顺手加定位」。
const vscode = require('vscode')
const fs = require('fs')
const { parseQuery, folderSpec, childPath } = require('./uri-args.js')

/** 排障用：设了 `ZJ_OPENER_LOG` 才写日志，平时零副作用。 */
function debug(...parts) {
  const file = process.env.ZJ_OPENER_LOG
  if (!file) return
  try {
    fs.appendFileSync(file, `[${new Date().toISOString().slice(11, 23)}] ${parts.join(' ')}\n`)
  } catch {}
}

const PENDING_KEY = 'zjOpener.pending'
/** 待定位文件位置的保鲜期：超过就当过期，避免下次无关窗口莫名跳转。 */
const PENDING_TTL = 120000

/** folderSpec() 的结果 → vscode.Uri。 */
function toUri(spec) {
  if (!spec) return null
  if (spec.scheme === 'raw') return vscode.Uri.parse(spec.uri)
  if (spec.scheme === 'vscode-remote') {
    return vscode.Uri.from({ scheme: 'vscode-remote', authority: spec.authority, path: spec.path })
  }
  return vscode.Uri.file(spec.path)
}

function openFolders() {
  return (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.toString())
}

/** 打开文件并定位；`preview: false` 让它留在编辑器分组里不被复用覆盖。 */
async function reveal(rootUri, rel, line, column) {
  const fileUri = rootUri.with({ path: childPath(rootUri.path, rel) })
  const doc = await vscode.workspace.openTextDocument(fileUri)
  const pos = new vscode.Position(Math.max(0, line - 1), Math.max(0, column - 1))
  const range = new vscode.Range(pos, pos)
  const editor = await vscode.window.showTextDocument(doc, { selection: range, preview: false })
  editor.revealRange(range, vscode.TextEditorRevealType.InCenter)
  debug('REVEALED', fileUri.toString(), `${line}:${column}`)
  return editor
}

/** 新窗口 activate 时消费 pending（同一个工程根才认）。 */
/** 从 `vscode://…` 原始串构造 Uri；`vscode.Uri.parse` 直接吃这种形态。 */
async function handleUriString(raw, ctx) {
  const uri = vscode.Uri.parse(raw)
  debug('injected', raw)
  await handle(uri, ctx)
}

async function flushPending(ctx) {
  const pending = ctx.globalState.get(PENDING_KEY)
  if (!pending) return
  if (Date.now() - pending.at > PENDING_TTL) {
    await ctx.globalState.update(PENDING_KEY, undefined)
    return
  }
  if (!openFolders().includes(pending.root)) return
  await ctx.globalState.update(PENDING_KEY, undefined)
  debug('flush', pending.root, pending.file)
  try {
    await reveal(vscode.Uri.parse(pending.root), pending.file, pending.line, pending.column)
  } catch (error) {
    debug('flush failed', String(error))
  }
}

async function handle(uri, ctx) {
  const target = parseQuery(uri.query)
  if (!target.root) {
    void vscode.window.showWarningMessage('zj-opener：链接缺少 root 参数')
    return
  }
  const rootUri = toUri(folderSpec(target.root, target.remote))
  if (!rootUri) return
  const key = rootUri.toString()
  debug('open', key, target.file || '-', `folders=${JSON.stringify(openFolders())}`)

  // 工程已经在这个窗口里：直接定位，不动窗口（不新开、不 reload）。
  if (openFolders().includes(key)) {
    await ctx.globalState.update(PENDING_KEY, undefined)
    if (target.file) {
      try {
        await reveal(rootUri, target.file, target.line, target.column)
      } catch (error) {
        debug('reveal failed', String(error))
        void vscode.window.showErrorMessage(`zj-opener：无法打开 ${target.file}（${String(error)}）`)
      }
    }
    return
  }

  if (target.file) {
    await ctx.globalState.update(PENDING_KEY, {
      root: key,
      file: target.file,
      line: target.line,
      column: target.column,
      at: Date.now(),
    })
  }
  // forceNewWindow: true —— 不顶掉用户当前工程窗口；同名工程已开时 VS Code 会复用那个窗口。
  await vscode.commands.executeCommand('vscode.openFolder', rootUri, { forceNewWindow: true })
  debug('openFolder(forceNewWindow:true) issued', key)
}

function activate(ctx) {
  debug('activate', `folders=${JSON.stringify(openFolders())}`)
  ctx.subscriptions.push(
    vscode.window.registerUriHandler({ handleUri: (uri) => handle(uri, ctx) })
  )
  // 排障/脚本入口：`ZJ_OPENER_URI` 里放一条完整链接，启动时按同一个处理器跑一遍。
  // `code --open-url` 在「启动时还没有窗口」的情况下不投递 URL，这条路可代替它。
  if (process.env.ZJ_OPENER_URI) {
    const injected = process.env.ZJ_OPENER_URI
    setTimeout(() => void handleUriString(injected, ctx), 1500)
  }
  // 新窗口里工作区可能还在装载，先立刻补一次，稍后再补一次。
  void flushPending(ctx)
  const timer = setTimeout(() => void flushPending(ctx), 2500)
  ctx.subscriptions.push({ dispose: () => clearTimeout(timer) })
}

function deactivate() {}

module.exports = { activate, deactivate }
