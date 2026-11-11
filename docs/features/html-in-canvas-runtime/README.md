# HTML-in-Canvas：脚本运行时（`<script>` / Vue / CSP）

**负责人**：画布 + 前端
**范围**：图元 HTML 的解析与执行、在线 IDE 式的运行期编译。
**这个文件夹回答用户最核心的问题**：「我要让 HTML 支持 `<script>`，Leafer 现在这套能解决吗？」

## 一句话结论

能，而且**比 iframe 更简单**：字面量 `<script>` 在 drawable 里会**照常执行**，Vue 3 运行时编译也跑得通。
但 `innerHTML` 注入的 `<script>` 仍然不执行（这是 DOM 铁律，不是 HTML-in-Canvas 的限制）。

## 关键分流表

| 写法 | 是否执行 |
|---|---|
| 文档里字面量 `<script>` | ✅ |
| `createElement('script')` + textContent + append | ✅ |
| `el.innerHTML = '…<script>…'` | ❌ |
| `insertAdjacentHTML` | ❌ |
| Shadow DOM 内部 `<script>` | ❌ |

## 验收命令

```bash
# Vue 3 运行时编译跑在 drawable 里
open -n -a "Google Chrome" --args --user-data-dir=/tmp/hic/ch157/prof \
  --allow-file-access-from-files --disable-backgrounding-occluded-windows \
  file:///tmp/hic/ch157/vue/v.html
# CSP 矩阵
ls /tmp/hic/ch157/cspd2
```

## 明确不做

- 不做「把 Vue 模板编译成 canvas 绘制指令」——直接让浏览器跑 DOM + Vue。
- 不支持 `innerHTML` 注入脚本（要支持就得自己做解析器，收益极低）。
