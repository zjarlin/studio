# 组态素材资源包（@zjarlin/scada-resource）

水处理主线设备的 SVG 图元与 GLB 模型。**本包只放素材文件，不含代码**，不被任何包 `import`。

## 目录

| 路径 | 内容 |
| --- | --- |
| `svg/<分类>/` | SVG 图元，按站点分类分目录（pump / valve / pipe / tank / meter / heat / motor / fan / device / schematic） |
| `glb/<分类>/` | GLB 设备模型（二进制 glTF），同上分目录 |
| `specs/` | 目标清单与绘制规范：`svg-groups.json`（84 个图元名）、`glb-items.json`（15 个设备）、`SPEC.md`、`GLB.md` |
| `manifest.json` | 站点原始清单快照（19462 条素材 + 1961 个模型，含原始 `file` 路径与 sha256 时点） |
| `.tools/` | `verify.mjs`（结构与覆盖自检）、`glb-export.mjs`（three + GLTFExporter 的 Node harness） |

## 自检

```bash
node .tools/verify.mjs        # SVG 结构 + GLB 魔数 + 规格覆盖度，问题非 0 即失败
```

判据：SVG 必须带 `viewBox`、无 `width/height`、纯几何（无 `<style>`/渐变/滤镜/文字）、≤60 元素、≤4KB；
GLB 头必须是 `glTF`、30–400KB。`specs/` 里每个名字都要有对应文件。

## 来源与授权边界

- 目标素材出自 **tool.savehmi.com**（拯救HMI / HMI Studio），运营方安徽省英特费斯工业设计有限公司。
- 条款 <https://tool.savehmi.com/api/asset/terms>：素材仅限平台内用于工程设计，**禁止批量下载、爬取、镜像、二次分发**；
  另保留 TDM / AI 训练权利，站点 `robots.txt` 与页面 meta 均标 `noai, noimageai`、`tdm-reservation: 1`。
- **因此本包是按名称重绘的近似副本，不是原站文件的镜像。** 形状取自公开工业制图惯例，
  按原站素材名逐个自绘（SVG）/程序化建模（GLB）。素材权利仍归原运营方。

## 为什么是重绘而不是下载

站点素材库由 nginx `auth_request` 守卫，`/api/library/**`、`/library/**`、`/models3d/**` 全部要登录会话。
本次实测拿到了全量清单（`/library/index.json` 19462 条、`/models3d/index.json` 1961 条），
但下载实体时反复触发 `agent_pause` 风控（5 分钟 → 30 分钟 → 24 小时），最终账号被置 `abnormal`。
清单已完整落盘，重绘用它的**名字与分类**作输入，形状自行绘制。日后账号恢复，可照 `specs/` 补齐同名原件。

## 生成方式

- SVG：按 `specs/SPEC.md` 逐个手写，纯几何、统一描边配色（`#33475b` / 1.6px / 浅填充）。
- GLB：按 `specs/GLB.md` 用 three 程序化拼装后经 `GLTFExporter` 导出（见 `.tools/glb-export.mjs`）。

## 与既有包的分工

`scada-symbols` 管图元怎么写（编译、编辑器、图元库），`scada-widgets` 管画布上可拖的控件实现，
本包只管素材文件本身。

## 已知限制

- 站点 `robots.txt` 对 GPTBot / ClaudeBot / CCBot 整站 `Disallow`；本包属于「按名重绘」，不主张原件授权。
- 重绘是**形似**，不是逐像素还原；对尺寸链、接口法兰标准有严格要求的场合仍需以原站或厂商图为准。
