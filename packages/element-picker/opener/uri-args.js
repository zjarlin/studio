// 一条 `vscode://zjarlin.zj-opener/open?root=…&file=…&line=…&column=…[&remote=…]`
// 的**纯解析层**：不 require vscode，便于用 node --test 直接验证。
//
// 约定（与浏览器侧 element-picker 的 handlerUrl 一一对应）：
// - root：编辑器那一侧的仓库绝对路径（本机 `/Users/…`、Windows `C:\…`、远程 `/opt/…`）
// - file：仓库内相对路径
// - line / column：1 基；缺省 1
// - remote：非空时表示 Remote-SSH 主机别名，工程在远程那台机器上

/**
 * 解析查询串。
 * @param {string} query 形如 `root=%2Frepo&file=ui%2Fsrc%2FA.vue&line=12`
 */
function parseQuery(query) {
  const params = new URLSearchParams(query || '')
  const root = (params.get('root') || '').trim()
  const remote = (params.get('remote') || '').trim()
  const file = (params.get('file') || '').trim()
  const line = Number.parseInt(params.get('line') || '', 10)
  const column = Number.parseInt(params.get('column') || '', 10)
  return {
    root,
    remote,
    file: file.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, ''),
    line: Number.isFinite(line) && line > 0 ? line : 1,
    column: Number.isFinite(column) && column > 0 ? column : 1,
  }
}

/**
 * 把 (root, remote) 变成工作区根节点描述。
 *
 * - root 本身是绝对 URI（`file://…` / `vscode-remote://…`）→ 原样用；
 * - 有 remote → `vscode-remote://ssh-remote+<别名><root>`；
 * - 否则当本机绝对路径。Windows 盘符（`C:/…` / `C:\…`）统一成正斜杠。
 */
function folderSpec(root, remote) {
  const raw = String(root || '').replace(/\\/g, '/')
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    return { scheme: 'raw', uri: raw }
  }
  if (!raw) return null
  const path = /^[a-z]:\//i.test(raw) || raw.startsWith('/') ? raw : `/${raw}`
  if (remote) {
    return { scheme: 'vscode-remote', authority: `ssh-remote+${remote}`, path }
  }
  return { scheme: 'file', path }
}

/**
 * 拼接工程根下的文件路径。
 *
 * 注意 Windows 的根是 `/c:/proj`（file URI 形态），这里只做「去掉尾斜杠再拼」，
 * 不动盘符大小写——VS Code 自己会归一。
 */
function childPath(rootPath, file) {
  const base = String(rootPath || '').replace(/\/+$/, '')
  const rel = String(file || '').replace(/^\/+/, '')
  return rel ? `${base}/${rel}` : base
}

module.exports = { parseQuery, folderSpec, childPath }
