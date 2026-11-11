# HTML-in-Canvas：iframe / srcdoc / 跨源的安全边界

**负责人**：安全
**范围**：`HtmlLiveLayer.vue` 的承载方式决策、不可信内容策略。
**这是本主题里唯一「会直接推翻现有实现」的结论。**

## 一句话结论

**凡是被 sandbox 或跨源的 iframe，一律画不出像素（全透明）。**
现有 `HtmlLiveLayer.vue` 用的是 `<iframe sandbox="allow-scripts" srcdoc=…>`——换成 drawable 后**必然空白**。

## 实测矩阵（Electron 46 / Chromium 159，file:// 与 http:// 双环境一致）

| iframe 形态 | 像素 |
|---|---|
| `srcdoc`，无 sandbox | ❌ 透明 |
| `srcdoc` + `sandbox="allow-scripts allow-same-origin"` | ❌ 透明 |
| `src` 同源文件，无 sandbox | ✅ |
| `src` 同源，`sandbox="allow-scripts"` | ❌ 透明 |
| `src` 同源，`sandbox="allow-scripts allow-same-origin"` | ✅ |
| `src` 跨源 / `data:` URL | ❌ 透明 |
| `src` `blob:` URL | ✅ |

**注意 `srcdoc` 这一行**：即使不加 sandbox 也画不出来。所以「把 srcdoc 改成 src=data:」也救不了。

## 验收命令

```bash
cd /tmp/cuiprobe && node srv2.cjs &   # 18787
cd /tmp/hice/e46 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron \
  /tmp/cuiprobe/runhttp.cjs            # PAGE=pc.html
```

## 结论

- **可信内容**（用户自己写的图元 HTML）→ 直接 DOM，不要 iframe。
- **不可信内容** → 继续 iframe + sandbox + **静态快照**，接受「不能实时重绘」。
