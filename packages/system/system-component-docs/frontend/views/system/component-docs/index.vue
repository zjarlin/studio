<template>
  <!--
    组件库文档：上栏筛选，下栏左分栏浏览（包 → 文档）、右渲染 README；未选中文档时是卡片矩阵总览。

    页面只做四件事：取文档（构建期已内联的 README 文本）、装配（Finder + 分栏 + 渲染器）、
    选布局（ElSplitter 两栏）、把「选中了哪一篇」翻译成 URL（`?doc=`）。
    Markdown 解析、链接归类、截图寻址全在同目录的纯函数里，模板里看不到一行样式逻辑。
  -->
  <div
    v-meta="{ parent: '/extensions', parentName: '扩展', name: '组件库文档', desc: 'common/components 各能力包自带的 README 与截图' }"
    class="page-viewport flex min-h-0 flex-col gap-3"
  >
    <ContentWrap :title="activeTitle" :message="activeMessage" class="shrink-0">
      <template #header>
        <ElInput
          v-model="keyword"
          class="w-[280px] max-w-full"
          clearable
          placeholder="按标题 / 包名 / 正文过滤"
          :prefix-icon="SearchIcon"
        />
        <ElTag type="info" effect="plain">{{ counts.packages }} 个包 · {{ counts.docs }} 篇文档</ElTag>
        <ElButton v-if="activeDoc" text @click="openOverview">总览</ElButton>
      </template>
    </ContentWrap>

    <ElSplitter class="min-h-0 flex-1 overflow-hidden rounded-lg">
      <!-- 分栏浏览至少要能**同时**看到「包」与「这个包里的文档」两栏才可读：
           两栏各 230px + 分隔线，再留一点边距就是 480px。更窄时 Finder 会横向滚动，
           屏幕上只剩两条被裁掉的细条，看着像坏了。 -->
      <ElSplitterPanel :size="'480px'" :min="'260px'" :max="'55%'">
        <Finder
          v-model:path="finderPath"
          :items="visibleItems"
          :column-width="230"
          label="组件库文档"
          empty-text="没有匹配的文档"
          @open="onFinderOpen"
        />
      </ElSplitterPanel>

      <ElSplitterPanel class="bg-[var(--el-bg-color)]">
        <template v-if="activeDoc">
          <div class="flex flex-wrap items-baseline gap-2 border-0 border-b border-solid border-[var(--el-border-color-lighter)] px-4 pb-2 pt-3">
            <span class="text-lg font-bold">{{ entry.title }}</span>
            <span class="text-xs text-[var(--el-text-color-secondary)]">{{ entry.packageLabel }}</span>
            <span class="flex-1" />
            <span class="font-mono text-xs text-[var(--el-text-color-placeholder)]">{{ entry.doc }}</span>
          </div>
          <div v-if="toc.length" class="flex flex-wrap gap-2 px-4 py-2">
            <ElTag
              v-for="item in toc"
              :key="item.id"
              size="small"
              effect="plain"
              class="cursor-pointer"
              @click="scrollTo(item.id)"
            >
              {{ item.text }}
            </ElTag>
          </div>
          <div class="px-4 pb-6">
            <ElEmpty v-if="!blocks.length" description="这篇文档还没有内容（README 为空或文件缺失）" />
            <DocBlocks v-else :blocks="blocks" :doc="activeDoc" :images="DOC_IMAGES" @open-doc="openDoc" />
          </div>
        </template>

        <div v-else class="flex flex-col gap-3 p-4">
          <p class="m-0 text-sm text-[var(--el-text-color-secondary)]">
            每篇文档都是对应能力包自己的 <code class="font-mono">README.md</code>：文案、截图与源码住在同一个目录，
            这个页面只负责把它们渲染出来。
          </p>
          <ElEmpty v-if="!visibleGroups.length" description="没有匹配的包或文档" />
          <CardMatrix v-else :items="visibleGroups" :key-of="(item) => item.id" min-column-width="300px">
            <template #default="{ item }">
              <ContentCard class="h-full">
                <template #preview>
                  <div class="flex h-full flex-col items-center justify-center gap-1">
                    <Icon :size="28" icon="ep:notebook" />
                    <span class="font-mono text-xs text-[var(--el-text-color-secondary)]">{{ item.id }}</span>
                  </div>
                </template>
                <strong>{{ item.label }}</strong>
                <span class="text-xs text-[var(--el-text-color-secondary)]">{{ item.summary }}</span>
                <template #actions>
                  <ElButton
                    v-for="doc in item.docs"
                    :key="doc.id"
                    size="small"
                    text
                    type="primary"
                    @click="openDoc(doc.id)"
                  >
                    {{ doc.label }}
                  </ElButton>
                </template>
              </ContentCard>
            </template>
          </CardMatrix>
        </div>
      </ElSplitterPanel>
    </ElSplitter>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElButton, ElEmpty, ElInput, ElSplitter, ElSplitterPanel, ElTag } from 'element-plus'
import { Search as SearchIcon } from '@element-plus/icons-vue'
import ContentCard from '@ui-kit/components/high-level/content-card/ContentCard.vue'
import CardMatrix from '@ui-kit/components/high-level/card-matrix/CardMatrix.vue'
import { Finder } from '@zjarlin/finder'
import { parseMarkdown } from './markdown.mjs'
import { DOC_MODEL, countOf, docEntry, finderItems, packageGroups } from './doc-model.mjs'
import { DOC_IMAGES, readmeOf } from './doc-sources'
import DocBlocks from './DocBlocks.vue'

defineOptions({ name: 'SystemComponentDocs', keepAlive: false })

const route = useRoute()
const router = useRouter()

const keyword = ref('')
const groups = packageGroups(DOC_MODEL)
const counts = countOf(DOC_MODEL)

/** 过滤只影响侧栏与总览卡片；已打开的文档不因过滤而关闭。 */
const visibleGroups = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  if (!query) return groups
  return groups
    .map((group) => ({
      ...group,
      docs: group.docs.filter(
        (doc) =>
          group.label.toLowerCase().includes(query) ||
          doc.label.toLowerCase().includes(query) ||
          doc.summary.toLowerCase().includes(query) ||
          readmeOf(doc.id).toLowerCase().includes(query)
      )
    }))
    .filter((group) => group.docs.length > 0)
})

/** 侧栏节点也从**过滤后**的分组推导：侧栏与总览卡片永远看到同一批文档。 */
const visibleItems = computed(() => finderItems(visibleGroups.value.flatMap(groupToEntry)))

/** 过滤后的分组 → 登记项（`finderItems` 只读 `doc`/`title`/`summary`/包字段）。 */
function groupToEntry(group) {
  return group.docs.map((doc) => {
    const entry = DOC_MODEL.find((item) => item.doc === doc.id)
    return entry ?? { doc: doc.id, package: group.id, packageLabel: group.label, packageSummary: group.summary, title: doc.label, summary: doc.summary }
  })
}

/** URL 是选中状态的唯一真源：`?doc=<相对 common/components 的路径>`。 */
const activeDoc = computed(() => {
  const value = route.query.doc
  const id = typeof value === 'string' ? value : ''
  return docEntry(id) === undefined ? '' : id
})

const entry = computed(() => docEntry(activeDoc.value) ?? DOC_MODEL[0])

const activeTitle = computed(() =>
  activeDoc.value ? `${entry.value.title} · ${entry.value.packageLabel}` : '组件库文档'
)
const activeMessage = computed(() =>
  activeDoc.value ? '' : 'common/components 下各能力包自带 README 与截图；选中即渲染，链接可分享。'
)

const parsed = computed(() =>
  activeDoc.value ? parseMarkdown(readmeOf(activeDoc.value)) : { blocks: [], toc: [] }
)
const blocks = computed(() => parsed.value.blocks)
const toc = computed(() => parsed.value.toc)

/**
 * 侧栏选中路径：它是**双向**的。
 * 用户点侧栏时它先变，再由 watcher 写 URL；URL 变（深链、浏览器前进后退）时它跟着回填。
 * 只把其中一半接上会得到「地址栏对了、侧栏还停在上一篇」的分离状态。
 */
const finderPath = ref<string[]>([])

watch(
  activeDoc,
  (id) => {
    finderPath.value = id ? [docEntry(id)?.package ?? '', id] : []
  },
  { immediate: true }
)

watch(
  finderPath,
  (path) => {
    const id = path[path.length - 1] ?? ''
    if (docEntry(id) && id !== activeDoc.value) openDoc(id)
  }
)

watch(
  () => route.hash,
  (hash) => {
    const id = String(hash ?? '').replace(/^#/, '')
    if (!id) return
    void nextTick(() => scrollTo(decodeURIComponent(id)))
  },
  { immediate: true }
)

function openDoc(doc: string, hash = '') {
  if (doc === activeDoc.value && !hash) return
  void router.replace({ query: { ...route.query, doc }, hash: hash ? `#${hash}` : undefined })
}

function openOverview() {
  void router.replace({ query: { ...route.query, doc: undefined }, hash: undefined })
}

function onFinderOpen(node: { id: string }) {
  if (docEntry(node.id)) openDoc(node.id)
}

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}
</script>
