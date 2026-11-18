# ZJ Opener（元素拾取卡片的「在 VS Code 打开」后端）

一条 `vscode://` 链接**一次**做完两件事：把工程目录设为工作区根，并把编辑器定位到
`文件:行:列`。

```
vscode://zjarlin.zj-opener/open?root=/Users/me/proj&file=ui/src/App.vue&line=12&column=3
vscode://zjarlin.zj-opener/open?root=/opt/app&file=ui/src/App.vue&line=12&column=3&remote=okm182
vscode://zjarlin.zj-opener/open?root=C:/work/proj&file=ui/src/App.vue&line=12&column=3
```

## 为什么必须是一个扩展

1. VS Code 自带的 `vscode://file/<文件>:行:列` 只会把文件塞进窗口，**不会设工作区根**。
   这台电脑上没有「已打开该工程」的窗口时，VS Code 会开一个空白工作区，
   资源管理器显示「无打开的文件夹」——就是用户最初报的那个现象。
2. 浏览器**一次用户手势只允许拉起一次**外部协议。所以「先点开工程、再点开文件」这种
   两步方案在浏览器侧不可能成立（第二次会被静默拦截）。
3. `vscode://<publisher>.<name>/<path>?<query>` 会分发给扩展的 `registerUriHandler`，
   由扩展在**一次**调用里先 `vscode.openFolder()` 再定位。这是唯一能一次搞定两条的通道，
   且**全平台通用**（macOS / Windows / Linux 都是同一份 VS Code、同一个协议），
   不需要任何 AppleScript / 原生 helper。

## 安装（每台开发机一次）

```bash
# macOS / Linux
./install.sh

# Windows（PowerShell）；也可直接双击 .vsix 由 VS Code 安装
npx --yes @vscode/vsce package --no-dependencies --allow-missing-repository
code --install-extension .\zj-opener-0.1.0.vsix --force
```

Remote-SSH 场景在**本地** VS Code 安装即可（扩展声明 `extensionKind: ["ui"]`，
在本地 UI 侧运行，不需要在远程装）。

## 行为

| 场景 | 结果 |
|---|---|
| 该工程未打开 | `vscode.openFolder(root, { forceNewWindow: true })` 开新窗口，新窗口激活后消费 pending 并定位 |
| 该工程已在某个窗口打开 | 不新开、不 reload，直接在该窗口定位 |
| `remote=okm182` | 打开 `vscode-remote://ssh-remote+okm182<root>`：Remote-SSH 窗口，**仍在本机**，只是文件在远程机器上 |
| 只给 `root`、不给 `file` | 只开工程 |
| pending 超过 2 分钟 | 丢弃，避免下次无关窗口莫名跳转 |

细节：

- **必须 `forceNewWindow: true`**：不加会顶掉用户当前工程窗口（实测 `folders` 被替换）。
- **不能用 `updateWorkspaceFolders()` 补定位**：那会触发窗口 reload。
- 扩展声明 `capabilities.untrustedWorkspaces.supported: true`。不声明的话，
  新克隆的目录处于「受限模式」，扩展**不会激活**，点链接毫无反应。
- 参数：`root` 是工程根的绝对路径（本机目录，或 Remote-SSH 的远程目录；Windows 盘符路径直接可用）；
  `file` 是仓库内相对路径；`line` / `column` 为 1 基。

## 排障

```bash
# 打开日志（写入指定文件），然后复现一次
ZJ_OPENER_LOG=/tmp/zj-opener.log code .
```

正常一次「工程未开」的调用：

```
activate folders=["file:///tmp/scratch"]
open file:///tmp/proj src/a.ts folders=["file:///tmp/scratch"]
openFolder(forceNewWindow:true) issued file:///tmp/proj
activate folders=["file:///tmp/proj"]          ← 新窗口
flush file:///tmp/proj src/a.ts
REVEALED file:///tmp/proj/src/a.ts 7:3
```

`ZJ_OPENER_URI` 可以直接注入一条链接（`code --open-url` 在启动时尚无窗口时不投递 URL，
这条路用于脚本化验证）：

```bash
ZJ_OPENER_LOG=/tmp/zj-opener.log \
ZJ_OPENER_URI="vscode://zjarlin.zj-opener/open?root=/tmp/proj&file=src/a.ts&line=7&column=3" \
  code --new-window /tmp/scratch
```

## 测试

```bash
node --test        # 20 条：
                   #  uri-args.test.mjs       纯解析（root/remote/Windows 盘符/中文）
                   #  extension.test.mjs      假 vscode 跑状态机（未开/已开/remote/过期 pending）
                   #  link-contract.test.mjs  跨包契约：浏览器侧 editorLinkUrl() 生成的链接
                   #                          必须被扩展侧 parseQuery() 原样还原
```

`link-contract.test.mjs` 直接 import `../frontend/browser.ts`（Node ≥22 的类型剥离），
所以「浏览器拼的串」和「扩展解析的串」永远只有一份约定，改参数名会立刻红。
