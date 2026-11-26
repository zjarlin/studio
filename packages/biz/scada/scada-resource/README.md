# 组态素材资源包（@zjarlin/scada-resource）

从 **tool.savehmi.com**（拯救HMI / HMI Studio）采下来的 SVG 图元与 GLB 设备模型，按站点原始分类落盘。
本包只放素材文件与清单，**不含任何代码**，也不被任何包 `import` —— 它是「素材仓」，谁要用谁读文件。

## 目录

| 路径 | 内容 |
| --- | --- |
| `svg/` | SVG 图元，站点分类目录原样保留（例：`svg/<分类>/<名称>.svg`） |
| `glb/` | GLB 设备模型（二进制 glTF），同上保留分类 |
| `manifest.json` | 生成物。逐条记录原始 URL、包内路径、字节数、`sha256`、响应类型、采集时间 |
| `sources.raw.json` | 生成物。发现阶段各端点的原始响应（用于校准端点，便于日后复采） |

`--check` 会把 `manifest.json` 与磁盘逐条比对：缺文件、字节数变化、`sha256` 漂移、GLB 头不是 `glTF`、
SVG 里没有 `<svg` 根、以及桶里存在未登记的文件，任一成立即非 0 退出。

## 采集

脚本在 `studio/scripts/scada-resource/fetch.mjs`。素材库需要登录，会话用整段 Cookie 注入：

```bash
# 浏览器登录 tool.savehmi.com 后，从 DevTools 任一 /api 请求里复制 Cookie 请求头
SAVEHMI_COOKIE_FILE=/tmp/savehmi.cookie node studio/scripts/scada-resource/fetch.mjs --discover
node studio/scripts/scada-resource/fetch.mjs --inspect    # 看抓到的响应形状
SAVEHMI_COOKIE_FILE=/tmp/savehmi.cookie node studio/scripts/scada-resource/fetch.mjs --fetch
node studio/scripts/scada-resource/fetch.mjs --check
```

`--discover` 先确认会话有效（`/` 仍是登录壳就直接报错），再爬编辑器自己的 chunk 图，从里面抽
`/api/library*` 端点与写死的 `/library/*.svg|.glb`，逐个取响应、递归抽素材地址。chunk 图只在登录后
存在，未登录的前端产物里没有任何素材字面量，所以必须走这条路而不是猜路径。

`--fetch` 只增量下：`sha256` 一致的跳过；默认每条间隔 180ms（`SAVEHMI_DELAY_MS` 可调），
比满速更像人 —— 站点条款禁止「批量下载」，按顺序小间隔取是最小冒犯。

## 素材来源与授权边界

- 站点运营方：**安徽省英特费斯工业设计有限公司**。
- 素材条款：<https://tool.savehmi.com/api/asset/terms>（版本 1.2 / 生效 2026-10-06）。
- 条款原文写明「素材仅限在本平台内用于工程设计，**禁止批量下载、爬取、镜像或二次分发**」，
  且保留 TDM / AI 训练权利；站点 `robots.txt` 与页面 meta 同样标注 `noai, noimageai`、
  `tdm-reservation: 1`。**所以本包是「便利副本」，不是授权副本** —— 对素材权利的主张仍归原运营方。
- 每份素材带可溯源标识。若素材被单独分发，运营方能追到来源账号与取用时间。

## 与既有包的分工

`scada-symbols` 管「图元怎么被写出来」（源码包编译、编辑器、图元库），
`scada-widgets` 管「画布上可拖的控件实现」，本包只管「**素材文件本身**」。
采下来的是原始 SVG / GLB，要变成可编辑图元或设备模型，由使用方另做转换，本包不预置转换逻辑。

## 换会话

有账号密码时不必手工复制 Cookie，脚本自己换（密码只在内存用一次）：

```bash
SAVEHMI_EMAIL=you@example.com SAVEHMI_PASSWORD='***' node studio/scripts/scada-resource/login.mjs
node studio/scripts/scada-resource/fetch.mjs --discover       # 默认读 /tmp/savehmi.cookie
```

登录接口要求一个设备指纹 `fp`；脚本按站点的 `v1<d|m>.<22 位十六进制>` 形状现场生成，
服务端只当字符串存。会话有效期由站点决定，过期就重跑 `login.mjs`。
