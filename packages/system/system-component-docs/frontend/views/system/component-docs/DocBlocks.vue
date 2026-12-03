<!--
  块级渲染：`parseMarkdown()` 的 blocks 逐个分派到 Element Plus / UnoCSS。

  这里唯一的手写样式是**排版**（行高、块间距、表格边框、代码块底色）——
  Markdown 产出的 `h2` / `p` / `table` / `pre` 没有 `class`，工具类挂不到元素上，
  用 `:deep()` 给它们做一套「文档排版」皮肤是这类渲染器唯一说得通的地方。
  组件自身的布局、间距、栅格仍然全部走工具类与 Element Plus。

  一切可交互元素都保持「原生语义 + Element Plus 组件」：标题带 id 供目录跳转，
  表格用原生 table（Element Plus 的 `el-table` 需要列定义，Markdown 的列是数据不是声明），
  代码块用 `pre > code`（行号与高亮不在本页职责内）。

  归一在 script 里做：表格单元格、图片地址、对齐类在这里一次算完。
  模板里若现算，同一格要调三四次 `parseInline()`，读起来像「每格结论都不一样」。
-->
<script setup lang="ts">
import { computed } from 'vue'
import { ElImage } from 'element-plus'
import { parseInline } from './markdown.mjs'
import { resolveImageKey } from './doc-model.mjs'
import DocInline from './DocInline.vue'

defineOptions({ name: 'DocBlocks' })

const props = defineProps<{
  blocks: readonly unknown[]
  doc: string
  images: Record<string, string>
}>()

const emit = defineEmits<{ openDoc: [doc: string, hash: string] }>()

/** 标题层级 → 工具类。写成表而不是模板字符串：UnoCSS 只认静态类名。 */
const HEADING_CLASS = {
  1: 'm-0 border-b border-[var(--el-border-color-lighter)] pb-2 text-2xl font-bold',
  2: 'mb-1 mt-6 text-xl font-bold',
  3: 'mb-1 mt-5 text-lg font-bold',
  4: 'mb-1 mt-4 text-base font-bold',
  5: 'mb-1 mt-4 text-sm font-bold',
  6: 'mb-1 mt-4 text-sm font-bold text-[var(--el-text-color-secondary)]'
}

/** 对齐 → 工具类。 */
const ALIGN_CLASS = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right'
}

const ready = computed(() => (props.blocks ?? []).map(normalizeBlock))

function headingClass(level) {
  return HEADING_CLASS[level] ?? HEADING_CLASS[6]
}

function alignClass(align) {
  return ALIGN_CLASS[align] ?? ALIGN_CLASS.left
}

function normalizeBlock(block) {
  const kind = block?.kind ?? 'paragraph'
  if (kind === 'table') {
    return {
      kind,
      head: (block.head ?? []).map((cell) => parseInline(cell)),
      align: (block.align ?? []).map(alignClass),
      rows: (block.rows ?? []).map((row) => row.map((cell) => parseInline(cell)))
    }
  }
  if (kind === 'image') {
    return {
      kind,
      alt: block.alt ?? '',
      src: block.src ?? '',
      url: resolveImageKey(props.doc, block.src, props.images) ?? ''
    }
  }
  if (kind === 'list') {
    return {
      kind,
      ordered: block.ordered === true,
      items: (block.items ?? []).map((item) => item.spans ?? parseInline(item.text ?? ''))
    }
  }
  if (kind === 'quote') {
    return { kind, blocks: block.blocks ?? [] }
  }
  return block
}
</script>

<template>
  <div v-for="(block, index) in ready" :key="index">
    <component
      :is="`h${block.level}`"
      v-if="block.kind === 'heading'"
      :id="block.id"
      :class="headingClass(block.level)"
    >
      <DocInline :spans="block.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)" />
    </component>

    <p v-else-if="block.kind === 'paragraph'" class="my-2 leading-7">
      <DocInline :spans="block.spans" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)" />
    </p>

    <component
      :is="block.ordered ? 'ol' : 'ul'"
      v-else-if="block.kind === 'list'"
      class="my-2 list-inside pl-2 leading-7"
      :class="block.ordered ? 'list-decimal' : 'list-disc'"
    >
      <li v-for="(item, itemIndex) in block.items" :key="itemIndex">
        <DocInline :spans="item" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)" />
      </li>
    </component>

    <blockquote
      v-else-if="block.kind === 'quote'"
      class="my-3 border-0 border-l-4 border-solid border-[var(--el-color-primary-light-7)] bg-[var(--el-fill-color-lighter)] px-3 py-2"
    >
      <DocBlocks :blocks="block.blocks" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)" />
    </blockquote>

    <div v-else-if="block.kind === 'table'" class="my-3 overflow-x-auto">
      <table class="doc-table w-full border-collapse text-sm">
        <thead>
          <tr>
            <th
              v-for="(cell, cellIndex) in block.head"
              :key="cellIndex"
              class="border border-[var(--el-border-color-lighter)] bg-[var(--el-fill-color-light)] px-3 py-2 font-bold"
              :class="block.align[cellIndex]"
            >
              <DocInline :spans="cell" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)" />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, rowIndex) in block.rows" :key="rowIndex">
            <td
              v-for="(cell, cellIndex) in row"
              :key="cellIndex"
              class="border border-[var(--el-border-color-lighter)] px-3 py-2 align-top"
              :class="block.align[cellIndex]"
            >
              <DocInline :spans="cell" :doc="doc" :images="images" @open-doc="(d, h) => emit('openDoc', d, h)" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <pre
      v-else-if="block.kind === 'code'"
      class="my-3 overflow-x-auto rounded-lg bg-[var(--el-fill-color-dark)] p-3 text-[13px] leading-6"
    ><code class="font-mono">{{ block.code }}</code></pre>

    <hr v-else-if="block.kind === 'rule'" class="my-5 border-0 border-t border-[var(--el-border-color-lighter)]" />

    <div v-else-if="block.kind === 'image'" class="my-3">
      <ElImage
        v-if="block.url"
        :src="block.url"
        :alt="block.alt"
        fit="contain"
        class="max-w-full rounded border border-[var(--el-border-color-lighter)]"
      />
      <span v-else class="text-sm text-[var(--el-text-color-secondary)]">{{ block.alt }}（{{ block.src }}）</span>
    </div>
  </div>
</template>
