// `composition-check` 的回归测试：度量内核的每个判据都要有「坏样本能抓到、合规样本不误报」。
//
// 这一层不能省 —— 判据几乎全是模板文本分析，最容易在没有负样本时悄悄退化成恒真：
// 页面范围少圈一个目录、`<style src>` 少认一种写法、死分支漏掉一次传导，
// 都会让 README 里的数字偏离事实，而门禁照样全绿。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { analyze, classifyStyle, variantRegions } from "../analyze.mjs";

const roots = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "composition-check-"));
  roots.push(root);
  return root;
}
function write(root, rel, content = "") {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}
function cleanup() {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
}
const emptyDir = () => mkdtempSync(join(tmpdir(), "composition-empty-"));

/** 把夹具目录里的 `.vue` 读成 analyze 的入参。 */
function run(root) {
  const sources = [];
  const collect = (dir) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, name.name);
      if (name.isDirectory()) collect(full);
      else if (name.name.endsWith(".vue"))
        sources.push({ file: full, text: readFileSync(full, "utf8") });
    }
  };
  collect(join(root, "studio/packages"));
  const empty = emptyDir();
  try {
    return analyze({ root, sources, extraDirs: [empty] });
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
}

// ─────────────────────────── 页面范围 ───────────────────────────
const PAGE = (body) =>
  `<template>${body}</template>\n<script setup>defineOptions({ name: 'X' })</script>\n`;

test("A1 页面体：被 views 直接挂载的组件计入页面范围，纯库组件不计", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Panel from '../../panel/Panel.vue'\nimport Chip from '../../panel/Chip.vue'\n</script>\n<template><Panel /></template>`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/panel/Panel.vue",
    PAGE('<div class="p"><Chip /></div>').replace("<Chip />", "<span/>"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/panel/Chip.vue",
    PAGE("<span/>"),
  );
  const r = run(root);
  cleanup();
  assert.equal(r.scope.views, 1);
  assert.deepEqual(
    r.page_bodies.map((b) => b.file),
    ["studio/packages/biz/demo/frontend/panel/Panel.vue"],
  );
});

test("A2 只数真正渲染的组件：import 了但模板没写不算挂载", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Panel from '../../panel/Panel.vue'\nimport Ghost from '../../panel/Ghost.vue'\n</script>\n<template><Panel /></template>`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/panel/Panel.vue",
    PAGE("<div/>"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/panel/Ghost.vue",
    PAGE("<div/>"),
  );
  const r = run(root);
  cleanup();
  assert.equal(r.scope.page_bodies, 1);
});

test("A3 注释掉的标签不算挂载", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Panel from '../../panel/Panel.vue'\n</script>\n<template><!-- <Panel /> --><div/></template>`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/panel/Panel.vue",
    PAGE("<div/>"),
  );
  const r = run(root);
  cleanup();
  assert.equal(r.scope.page_bodies, 0);
});

test("A4 views 之内互相挂载不重复计数", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Inner from '../demo/Inner.vue'\n</script>\n<template><Inner /></template>`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/Inner.vue",
    PAGE("<div/>"),
  );
  const r = run(root);
  cleanup();
  assert.equal(r.scope.views, 2);
  assert.equal(r.scope.page_bodies, 0);
});

// ─────────────────────────── 样式体积 ───────────────────────────
test("B1 <style src> 的两种写法都跟随解析", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<template><div/></template>\n<style scoped src="./a.css"></style>`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/a.css",
    "/* 注释 */\n.p { color: red; }\n.q { color: blue; }\n",
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index2.vue",
    `<template><div/></template>\n<style scoped src="./b.css" />`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/b.css",
    ".r { color: red; }\n",
  );
  const r = run(root);
  cleanup();
  assert.equal(r.css.views_inline, 0);
  assert.equal(r.css.views_external, 3);
  assert.equal(r.views.with_style_tag, 2);
  assert.equal(r.views.with_declarations, 2);
});

test("B2 同一份外部皮肤被多个页面引用只记一次，但每次引用都算「有声明」", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/rule-form.css",
    ".a{}\n.b{}\n.c{}\n",
  );
  for (const n of ["One", "Two"]) {
    write(
      root,
      `studio/packages/biz/demo/frontend/views/demo/${n}.vue`,
      `<template><div/></template>\n<style scoped src="./rule-form.css"></style>`,
    );
  }
  const r = run(root);
  cleanup();
  assert.equal(r.views.with_declarations, 2);
  assert.deepEqual(r.css.shared_external_skins, [
    {
      file: "studio/packages/biz/demo/frontend/views/demo/rule-form.css",
      lines: 3,
    },
  ]);
});

test("B3 空的 <style> 不计「真有声明」，与纯 src 区分", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<template><div/></template>\n<style scoped>\n/* 只有注释 */\n</style>`,
  );
  const r = run(root);
  cleanup();
  assert.equal(r.views.with_style_tag, 1);
  assert.equal(r.views.with_declarations, 0);
  assert.equal(r.css.views_inline, 0);
});

// ─────────────────────────── 违规面计数 ───────────────────────────
test("C1 :deep(.el-*) 只数 Element Plus 内部结构，不数对自有 class 的 :deep", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<template><div/></template>\n<style scoped>\n:deep(.el-input__wrapper) { padding: 0 }\n:deep(.mine) { color: red }\n</style>`,
  );
  const r = run(root);
  cleanup();
  assert.equal(r.views.deep_el, 1);
  assert.equal(r.views.deep_el_files, 1);
});

test("C2 数据驱动的 :style 不算字面量 style 违规", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<template><div style="display:flex"><span :style="rowStyle(row)" /></div></template>`,
  );
  const r = run(root);
  cleanup();
  assert.equal(r.views.static_style, 1);
});

test("C3 单文件 ≥6 个表单字段才计入「字段清单没有外置」", () => {
  const root = fixture();
  const item = '<el-form-item label="x"><el-input /></el-form-item>';
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/many.vue",
    `<template><el-form>${item.repeat(6)}</el-form></template>`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/few.vue",
    `<template><el-form>${item.repeat(5)}</el-form></template>`,
  );
  const r = run(root);
  cleanup();
  assert.equal(r.views.form_items, 11);
  assert.equal(r.views.form_items_ge6, 1);
});

test("C4 grid-template-columns 按页面计文件数与次数", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<template><div/></template>\n<style scoped>\n.a{grid-template-columns:1fr 1fr}\n.b{grid-template-columns:1fr}\n</style>`,
  );
  const r = run(root);
  cleanup();
  assert.equal(r.views.grid, 2);
  assert.equal(r.views.grid_files, 1);
});

// ─────────────────────────── variant 分支区域 ───────────────────────────
test("D1 v-if / v-else 的区域边界与兄弟链", () => {
  const regions = variantRegions(
    "<section v-if=\"variant === 'page'\"><b/></section><details v-else><i/></details>",
  );
  assert.equal(regions.length, 2);
  assert.deepEqual(regions.map((r) => r.value).sort(), [null, "page"].sort());
  assert.deepEqual(regions.find((r) => r.value === null).chain, ["page"]);
});

test("D2 嵌套区域：内层调用点归到最内层", () => {
  const tpl = `<div v-if="variant === 'page'"><div v-if="variant !== 'inline'"><Card/></div></div>`;
  const regions = variantRegions(tpl);
  const cardAt = tpl.indexOf("<Card/>");
  const inner = regions.filter((r) => cardAt >= r.start && cardAt < r.end);
  assert.equal(inner.length, 1);
  assert.equal(inner[0].value, "page");
});

// ─────────────────────────── dead branch 传导 ───────────────────────────
const decl = (name, values, def) =>
  `<template><slot/></template>\n<script setup>\ndefineOptions({ name: '${name}' })\ndefineProps<{ variant?: ${values.map((v) => `'${v}'`).join(" | ")} }>()\nwithDefaults(defineProps<any>(), { variant: '${def}' })\n</script>`;

test("E1 全部调用点同值 → 其余分支判死", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/lib/Lib.vue",
    decl("Lib", ["inline", "page"], "inline"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Lib from '@lib/Lib.vue'\n</script>\n<template><Lib variant="page" /></template>`,
  );
  const r = run(root);
  cleanup();
  const lib = r.literal_variants.find((v) => v.name === "Lib");
  assert.deepEqual(lib.values, ["inline", "page"]);
  assert.deepEqual(lib.dead_branches, ["inline"]);
  assert.deepEqual(lib.live_values, ["page"]);
});

test("E2 省略属性 → 只有默认值可达，另一支仍判死（不是「省略所以都不是死码」）", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/lib/Lib.vue",
    decl("Lib", ["inline", "page"], "inline"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Lib from '@lib/Lib.vue'\n</script>\n<template><Lib /></template>`,
  );
  const r = run(root);
  cleanup();
  const lib = r.literal_variants.find((v) => v.name === "Lib");
  assert.deepEqual(lib.live_values, ["inline"]);
  assert.deepEqual(lib.dead_branches, ["page"]);
});

test("E2b 零调用点不判死：共享件可能给外部消费者用", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/lib/Lib.vue",
    decl("Lib", ["inline", "page"], "inline"),
  );
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/lib/Other.vue",
    PAGE("<div/>"),
  );
  const r = run(root);
  cleanup();
  const lib = r.literal_variants.find((v) => v.name === "Lib");
  assert.equal(lib.call_sites, 0);
  assert.deepEqual(lib.dead_branches, []);
});

test("E3 动态绑定无法解析时不判死（宁可漏报，不误伤透传）", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/lib/Lib.vue",
    decl("Lib", ["inline", "page"], "inline"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Lib from '@lib/Lib.vue'\nconst v = something()\n</script>\n<template><Lib :variant="v" /></template>`,
  );
  const r = run(root);
  cleanup();
  const lib = r.literal_variants.find((v) => v.name === "Lib");
  assert.deepEqual(lib.dead_branches, []);
});

test("E4 传导：A 的死分支里调用 B → B 的对应分支也判死", () => {
  const root = fixture();
  // A：page / inline 两支，但只有 page 被调用；inline 支里渲染 B 且传 inline
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/a/A.vue",
    `
<template>
  <section v-if="variant === 'page'"><B variant="page" /></section>
  <details v-else><B variant="inline" /></details>
</template>
<script setup>
import B from '../b/B.vue'
defineOptions({ name: 'A' })
withDefaults(defineProps<{ variant?: 'inline' | 'page' }>(), { variant: 'inline' })
</script>`,
  );
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/b/B.vue",
    decl("B", ["inline", "page"], "inline"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport A from '@a/A.vue'\n</script>\n<template><A variant="page" /></template>`,
  );
  const r = run(root);
  cleanup();
  const a = r.literal_variants.find((v) => v.name === "A");
  const b = r.literal_variants.find((v) => v.name === "B");
  assert.deepEqual(a.dead_branches, ["inline"]);
  assert.deepEqual(b.dead_branches, ["inline"]);
  assert.deepEqual(b.live_values, ["page"]);
});

test("E5 两支都有真实调用点时都不报（ConnectionEditor 的正样本）", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/e/E.vue",
    decl("E", ["setup", "existing"], "existing"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/a.vue",
    `<script setup>\nimport E from '@e/E.vue'\n</script>\n<template><E variant="setup" /></template>`,
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/b.vue",
    `<script setup>\nimport E from '@e/E.vue'\n</script>\n<template><E /></template>`,
  );
  const r = run(root);
  cleanup();
  assert.deepEqual(
    r.literal_variants.find((v) => v.name === "E").dead_branches,
    [],
  );
});

test('E7 透传 :variant="variant" 收窄到宿主值域，且与所在分支求交', () => {
  const root = fixture();
  // 宿主：page / inline 两支，inline 支里透传给 Inner；page 支里也透传
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/outer/Outer.vue",
    `
<template>
  <section v-if="variant === 'page'"><Inner :variant="variant" /></section>
  <details v-else><Inner :variant="variant" /></details>
</template>
<script setup>
import Inner from '../inner/Inner.vue'
defineOptions({ name: 'Outer' })
withDefaults(defineProps<{ variant?: 'inline' | 'page' }>(), { variant: 'inline' })
</script>`,
  );
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/inner/Inner.vue",
    decl("Inner", ["inline", "page"], "inline"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Outer from '@o/Outer.vue'\n</script>\n<template><Outer variant="page" /></template>`,
  );
  const r = run(root);
  cleanup();
  const inner = r.literal_variants.find((v) => v.name === "Inner");
  assert.deepEqual(inner.live_values, ["page"]);
  assert.deepEqual(inner.dead_branches, ["inline"]);
});

test("E6 单值联合不是「分支」，不进入死分支判定", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/f/F.vue",
    decl("F", ["only"], "only"),
  );
  const r = run(root);
  cleanup();
  assert.equal(r.literal_variants.length, 0);
});

// ────────────────────── 组件库样式分类（批 1 的工作量口径） ──────────────────────
// 这一组的价值在于「口径」：`layout` 与 `skin` 是可原子化的，`keyframes` / `deep` / `pseudo`
// 是三类许可，`other` 是渐变与 SCSS 插值这类终究要留在 <style> 的。四者混淆会让
// 「布局占多少」这种结论算错（本规格初稿就把 84% 的「非许可声明」误标成了「布局」）。
const cssOf = (body, attrs = " scoped") =>
  `<template><div/></template>\n<style${attrs}>${body}</style>\n`;

test("F1 单条规则：布局与皮肤分开计数", () => {
  const c = classifyStyle(cssOf(".a{display:flex;color:red}"));
  assert.deepEqual(
    { layout: c.layout, skin: c.skin, total: c.total },
    { layout: 1, skin: 1, total: 2 },
  );
});

test("F2 @media 里的规则要拆开计数，不能被外层包装吞成一条", () => {
  const c = classifyStyle(
    cssOf("@media (max-width:600px){.a{display:grid;color:red}}"),
  );
  assert.deepEqual(
    { layout: c.layout, skin: c.skin, total: c.total },
    { layout: 1, skin: 1, total: 2 },
  );
});

test("F3 SCSS 里嵌套在规则内的 @media 归到最近的选择器，不丢声明", () => {
  const c = classifyStyle(
    cssOf(
      ".a{display:flex;@media (min-width:600px){padding:4px}}",
      ' lang="scss"',
    ),
  );
  assert.equal(c.layout, 2);
  assert.equal(c.total, 2);
});

test("F4 三类许可各自成桶：:deep / 伪元素 / @keyframes", () => {
  const deep = classifyStyle(cssOf(":deep(.el-input__wrapper){padding:0}"));
  assert.deepEqual(
    { layout: deep.layout, deep: deep.deep },
    { layout: 0, deep: 1 },
  );
  const pseudo = classifyStyle(cssOf('.a::before{content:"x"}'));
  assert.deepEqual(
    { pseudo: pseudo.pseudo, total: pseudo.total },
    { pseudo: 1, total: 1 },
  );
  const kf = classifyStyle(
    cssOf(
      "@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}",
    ),
  );
  assert.deepEqual(
    { keyframes: kf.keyframes, skin: kf.skin },
    { keyframes: 2, skin: 0 },
  );
});

test("F4b 嵌套在 :deep 里的 SCSS 子规则仍算许可，旁边的自有 class 照常计数", () => {
  const c = classifyStyle(
    cssOf(
      ".box{:deep(.el-upload){.el-upload-dragger{display:flex;border:1px dashed #ccc}}.tip{line-height:18px}}",
      ' lang="scss"',
    ),
  );
  assert.deepEqual(
    { layout: c.layout, skin: c.skin, deep: c.deep, total: c.total },
    { layout: 0, skin: 1, deep: 2, total: 3 },
  );
});

test("F5 多行声明算一条：transition 续行不会虚报成三行", () => {
  const c = classifyStyle(
    cssOf(".a{transition:\n  border-color 160ms,\n  box-shadow 160ms;}"),
  );
  assert.deepEqual({ skin: c.skin, total: c.total }, { skin: 1, total: 1 });
});

test("F6 SCSS 的 // 注释不是声明；url() 里的 // 不截断", () => {
  const c = classifyStyle(
    cssOf(".a{display:flex; // 说明\n color:red}", ' lang="scss"'),
  );
  assert.deepEqual(
    { layout: c.layout, skin: c.skin, total: c.total },
    { layout: 1, skin: 1, total: 2 },
  );
  const url = classifyStyle(cssOf(".a{background-image:url(https://x/y.png)}"));
  assert.ok(url.total >= 1, "url() 里的 // 不能被当成行注释吃掉");
});

test("F7 渐变与 SCSS 插值落进 other，不算进可迁移的工作量", () => {
  const c = classifyStyle(
    cssOf(".a{background:linear-gradient(45deg,#fff 25%,transparent 25%)}"),
  );
  assert.deepEqual(
    { layout: c.layout, skin: c.skin, other: c.other },
    { layout: 0, skin: 0, other: 1 },
  );
  const scss = classifyStyle(
    cssOf(".a{background:$prefix-cls}", ' lang="scss"'),
  );
  assert.equal(scss.other, 1);
});

test("F8 <style src> 不重复计入分类（外部皮肤只在页面口径里算）", () => {
  const c = classifyStyle(
    '<template><div/></template>\n<style scoped src="./x.css"></style>\n',
  );
  assert.equal(c.total, 0);
});

test("F9 组件库口径：可迁移 = 布局 + 皮肤，许可与其余不摊进工作量", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/components/ui-icon/frontend/demo/Demo.vue",
    `${cssOf('.a{display:flex;gap:8px;color:var(--el-text-color-regular)}\n.b::before{content:""}')}`,
  );
  const r = run(root);
  cleanup();
  const c = r.component_style;
  assert.equal(c.files, 1);
  assert.equal(c.layout, 2);
  assert.equal(c.skin, 1);
  assert.equal(c.pseudo, 1);
  assert.equal(c.migratable, 3);
  assert.equal(c.permitted, 1);
});
