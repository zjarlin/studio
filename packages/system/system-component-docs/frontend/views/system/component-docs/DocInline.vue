<!--
  行内片段渲染：把 `parseInline()` 的 span 结构画出来，不拼 HTML 字符串。

  为什么不 `v-html`：README 是仓内文件，但它同样可能被第三方包贡献；拼 HTML 的
  解析器一旦有一个洞，就是全站的 XSS 面。这里每个 span 都是 Vue 元素，
  Vue 自动转义文本，链接地址经过 `classifyHref()` 分类后才决定渲染成什么。

  预先归一：所有 span 在这里一次性算好链接分类与截图地址，模板只读字段。
  否则模板里要反复调 `classifyHref(span)`，读起来像「同一个链接有三种结论」。

  链接分类（`doc` / `external` / `asset` / `anchor`）的判定在 `doc-model.mjs`：
  - `doc`：站内另一篇文档，点击时 emit `openDoc`（页面负责写 URL）；
  - `external`：新窗口 + `rel="noreferrer"`；
  - `asset`：站内没有源码浏览器，渲染成代码样式并附路径，不造死链；
  - `anchor`：交给浏览器原生跳转（页内锚点由渲染出的 `id` 提供）。
-->
<script setup lang="ts">
import { computed } from 'vue'
import { ElImage } from 'element-plus'
import { classifyHref, resolveImageKey } from './doc-model.mjs'

defineOptions({ name: 'DocInline' })

const props = defineProps<{
  spans: readonly unknown[]
  /** 所属文档标识；相对链接与截图都相对它解析。 */
  doc: string
  /** 截图资源表（`?url` glob 的结果）。 */
  images: Record<string, string>
}>()

const emit = defineEmits<{ openDoc: [doc: string, hash: string] }>()

const list = computed(() => normalizeSpans(props.spans))

/** 归一成渲染节点：链接分类、截图地址在这里一次算完。 */
function normalizeSpans(spans) {
  if (!Array.isArray(spans)) return []
  return spans.map((span) => {
    const kind = span?.kind ?? 'text'
    const node = {
      kind,
      text: span?.text ?? '',
      alt: span?.alt ?? '',
      target: null,
      image: '',
      spans: normalizeSpans(span?.spans)
    }
    if (kind === 'link') node.target = classifyHref(props.doc, span?.href)
    if (kind === 'image') node.image = resolveImageKey(props.doc, span?.src, props.images) ?? ''
    return node
  })
}

function onDocLink(node, event: MouseEvent) {
  if (node.target.kind !== 'doc') return
  event.preventDefault()
  emit('openDoc', node.target.doc, node.target.hash)
}
</script>

<template>
  <template v-for="(node, index) in list" :key="index">
    <code
      v-if="node.kind === 'code'"
      class="rounded bg-[var(--el-fill-color-light)] px-1.5 py-0.5 font-mono text-[0.92em] text-[var(--el-color-primary)]"
      >{{ node.text }}</code
    >
    <strong v-else-if="node.kind === 'strong'"
      ><DocInline :spans="node.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)"
    /></strong>
    <em v-else-if="node.kind === 'em'"
      ><DocInline :spans="node.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)"
    /></em>
    <template v-else-if="node.kind === 'image'">
      <ElImage
        v-if="node.image"
        :src="node.image"
        :alt="node.alt"
        fit="contain"
        class="my-2 inline-block max-w-full rounded border border-[var(--el-border-color-lighter)]"
      />
      <code
        v-else
        class="rounded bg-[var(--el-fill-color-light)] px-1.5 py-0.5 font-mono text-[0.92em] text-[var(--el-text-color-secondary)]"
        >{{ node.alt }}</code
      >
    </template>
    <template v-else-if="node.kind === 'link'">
      <a
        v-if="node.target.kind === 'external'"
        :href="node.target.href"
        target="_blank"
        rel="noreferrer"
        class="text-[var(--el-color-primary)] hover:underline"
        ><DocInline :spans="node.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)"
      /></a>
      <a
        v-else-if="node.target.kind === 'doc'"
        :href="node.target.hash ? `#${node.target.hash}` : undefined"
        title="站内文档"
        class="text-[var(--el-color-primary)] hover:underline"
        @click="onDocLink(node, $event)"
        ><DocInline :spans="node.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)"
      /></a>
      <a
        v-else-if="node.target.kind === 'anchor'"
        :href="`#${node.target.hash}`"
        class="text-[var(--el-color-primary)] hover:underline"
        ><DocInline :spans="node.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)"
      /></a>
      <code
        v-else
        :title="`仓内文件：${node.target.path}`"
        class="rounded bg-[var(--el-fill-color-light)] px-1.5 py-0.5 font-mono text-[0.92em] text-[var(--el-text-color-secondary)]"
        ><DocInline :spans="node.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)"
      /></code>
    </template>
    <template v-else>{{ node.text }}</template>
  </template>
</template>
