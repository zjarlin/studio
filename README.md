# @zjarlin/studio

可独立发布的 `@zjarlin` 包（npm 发布出口）。一个仓、一份工作流、按 tag 前缀发多个包。

| 包 | 目录 | 说明 |
| --- | --- | --- |
| `@zjarlin/element-picker` | [`packages/element-picker`](packages/element-picker) | 浏览器元素拾取 → 源码定位（构建期标记 + 运行期拾取器） |

## 发布

```bash
# 改 packages/<name>/package.json 的 version
git tag element-picker-v0.2.0
git push origin element-picker-v0.2.0
# → .github/workflows/publish.yml 按 tag 前缀选包，OIDC + provenance 发布
```

新包首发仍需一次带 token 的 `npm publish`（npm 不支持用 OIDC 发布尚不存在的包），
随后在 npmjs.com 的包设置里登记 trusted publisher（`zjarlin/studio` + `publish.yml`）。
