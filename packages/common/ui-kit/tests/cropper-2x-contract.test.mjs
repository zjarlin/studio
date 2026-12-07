// cropperjs 2.x 封装的三条硬约束。
//
// 真实事故（2026-12 升 cropperjs 1.7 → 2.3）：2.x 不是 1.x 的 API 改版，而是一次重写
// （Options 对象 → Web Components，`crop` → `<cropper-selection>` 的 `change`，
// 同步 `getCroppedCanvas()` → 异步 `$toCanvas()`）。三条约束一旦被「顺手简化」，
// 症状都是**类型检查、构建、单测全绿**，只有人打开头像弹窗才看得见：
//
// 1. 舞台必须**包住** `<img>`，不能做它的兄弟。上游构造时执行
//    `container.insertBefore(fragment, element.nextSibling)`，跨父节点直接
//    `NotFoundError: The node before which the new node is to be inserted is not a child`，
//    弹窗里只剩一个空框（本次实测的第一处崩溃）。
// 2. 布尔属性「存在即真」：写 `rotatable="false"` 仍然是开，`attributeChangedCallback`
//    只看 value 是否为 `null`。关掉的项必须 `removeAttribute`（封装里是 `toggleAttribute`）。
// 3. 圆形裁剪必须落到 `<cropper-selection>` 的 `border-radius`：它参与 `$toCanvas()`
//    的像素合成。只写 CSS 的话界面是圆的、导出的头像仍是方图 —— 上传后才发现。
//
// 第 4 条（`destroy()` 不许清空舞台）是 1 的推论：舞台里那个 `<img>` 是 Vue 管的节点，
// 谁 `replaceChildren()` 谁就把 `imgElRef` 指向脱离文档的节点，换图时整块裁剪层消失。
//
// 判据只能落在源码文本上：这些是浏览器里的行为，node:test 里没有 DOM 可跑。
// 浏览器口径的「弹窗真的出图」由 `node scripts/component-shots/shoot.mjs ui-cropper-modal` 守。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const source = readFileSync(
  fileURLToPath(new URL('../frontend/components/cropper/src/Cropper.vue', import.meta.url)),
  'utf8'
)

test('舞台包住 <img>：cropperjs 2.x 只能在同一个父节点里插裁剪层', () => {
  const stage = source.match(/<div ref="stageElRef"[\s\S]*?<\/div>/)
  assert.ok(stage, '找不到舞台节点（ref="stageElRef"）')
  assert.match(stage[0], /<img[\s\S]*?ref="imgElRef"/, '舞台里必须直接是入口 <img>')
  // 反过来钉住旧写法：`<img>` 在前、舞台在后（兄弟关系）会抛 NotFoundError。
  assert.ok(
    source.indexOf('ref="imgElRef"') > source.indexOf('ref="stageElRef"'),
    '入口 <img> 必须在舞台内部，不能排在舞台之前'
  )
})

test('布尔开关走 removeAttribute：写 "false" 在 2.x 里仍然是开', () => {
  // 一旦有人改回 `image.setAttribute('rotatable', String(enabled))`，
  // 关掉旋转的配置就静默失效（元素上多了个 `rotatable="false"`，属性仍在）。
  assert.match(source, /function toggleAttribute\([\s\S]*?removeAttribute\(name\)/)
  for (const name of ['rotatable', 'scalable', 'translatable']) {
    assert.match(
      source,
      new RegExp(`toggleAttribute\\(image, '${name}',`),
      `图片的 ${name} 必须经 toggleAttribute`
    )
  }
  assert.doesNotMatch(
    source,
    /setAttribute\('(rotatable|scalable|translatable|movable|resizable|background)', String\(/,
    '布尔属性不得写成字符串（2.x 存在即真）'
  )
})

test('圆形裁剪落在 selection 的 border-radius 上：CSS 只改显示，不改导出的像素', () => {
  assert.match(source, /selection\.setAttribute\('border-radius', '50%'\)/)
})

test('棋盘格背景由 <cropper-canvas background> 提供，透明图才看得见边界', () => {
  assert.match(source, /<cropper-canvas background/)
})

/** 去掉 `//` 行注释：判据是「有没有这次调用」，注释里解释它不算。 */
const withoutComments = (text) =>
  text
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n')

test('destroy() 只交给 cropperjs，不清空 Vue 管的舞台子节点', () => {
  const destroy = source.match(/function destroy\(\)[\s\S]*?\n\}/)
  assert.ok(destroy, '找不到 destroy()')
  assert.doesNotMatch(
    withoutComments(destroy[0]),
    /replaceChildren\(/,
    '舞台里的 <img> 归 Vue，清空后换图会消失'
  )
})

test('src 变化要重建裁剪层：2.x 不会自己换图', () => {
  assert.match(source, /watch\(\s*\(\) => props\.src,[\s\S]*?destroy\(\)[\s\S]*?init\(\)/)
})
