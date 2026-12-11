<script setup lang="ts">
// 顶栏入口：右上角一个图标按钮，点开后用抽屉承载插件市场面板。
//
// 为什么由**壳**接线：布局包不认识市场，市场包也不该反向依赖布局。壳
// （`@zjarlin/layout/di` 的 `PluginMarketHeaderCompiletimePlugin`）把本组件
// `contribute()` 成一条 `LayoutHeaderContribution`，两个包各自保持单向依赖，
// 卸载任一侧都不会留下悬空引用。
//
// 图标用内联 SVG：本包的 peer 只有 ui-kit / vue / vue-router，为了一个 18px 的图标
// 再添一份 element-plus 依赖，收益不抵装配与锁文件成本。
//
// 抽屉不用 `el-drawer`：它会把内容 teleport 到 body，`padding` 与 `class` 都要靠
// Element Plus 的内部结构透传；这里只需要「遮罩 + 面板 + Esc 关闭」，自己写 30 行
// 样式反而没有隐式依赖。
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { checkPermi, checkRole } from "@zjarlin/ui-ports/host";
import PluginMarketPanel from "./PluginMarketPanel.vue";

defineOptions({ name: "PluginMarketLauncher" });

const title = "插件市场";
const open = ref(false);

// 装配与卸载会改当前运行的 Fiber，属平台级操作：与「数据库连接」同一档，
// 只对超级管理员与全权限主体（`*:*:*`）可见。侧栏「扩展 → 插件市场」仍按菜单授权展示，
// 两条入口读同一份市场状态，这里只是不给普通角色一个能撤掉别人功能的按钮。
const visible = computed(
  () => checkRole(["super_admin"]) || checkPermi(["*:*:*"]),
);

const close = (): void => {
  open.value = false;
};

// Esc 关闭：抽屉盖住了页面，用户第一反应是按键而不是找遮罩。
// 用捕获阶段 + `stopImmediatePropagation`：壳的 `useShellLayout` 也在 window 上听 Esc
// 去关移动端侧栏，同节点的冒泡监听按注册顺序执行，`stopPropagation` 拦不住它。
const onKeydown = (event: KeyboardEvent): void => {
  if (event.key === "Escape" && open.value) {
    event.stopImmediatePropagation();
    close();
  }
};
onMounted(() => window.addEventListener("keydown", onKeydown, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown, true));
</script>

<template>
  <!-- 单元素根节点：`ShellHeader` 会给每个贡献透传 `class`，根节点若是 v-if 的注释
       或 fragment，Vue 会报「Extraneous non-props attributes」并且 class 静默丢失。
       因此 `v-if` 只放在按钮与传送门上，外层 span 始终存在（无内容时宽度为 0）。 -->
  <span class="market-launcher">
    <button
      v-if="visible"
      type="button"
      class="market-launcher-button"
      :aria-label="title"
      :title="title"
      :aria-expanded="open"
      @click="open = true"
    >
      <svg
        class="market-launcher-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <rect x="4" y="4" width="6.6" height="6.6" rx="1.7" />
        <rect x="13.4" y="4" width="6.6" height="6.6" rx="1.7" />
        <rect x="4" y="13.4" width="6.6" height="6.6" rx="1.7" />
        <rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.7" />
      </svg>
    </button>
    <Teleport v-if="visible" to="body">
      <div v-if="open" class="market-launcher-overlay" @click.self="close">
        <section
          class="market-launcher-dialog"
          role="dialog"
          aria-modal="true"
          :aria-label="title"
        >
          <header class="market-launcher-head">
            <strong>{{ title }}</strong>
            <button
              type="button"
              class="market-launcher-close"
              aria-label="关闭"
              @click="close"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>
          <div class="market-launcher-body">
            <PluginMarketPanel :sync-query="false" embedded />
          </div>
        </section>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
/* 尺寸与字号取 tokens.css 的顶栏图标位：并排的图标差 1px 就看得出错位。
   这里不复用宿主 `.icon-button` 类名——本包要能脱离壳单独挂载，
   借宿主的类名会变成删样式就静默变形的隐式依赖。 */
.market-launcher {
  display: inline-flex;
  align-items: center;
  height: 100%;
}

.market-launcher-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: var(--top-icon-button-width, 38px);
  height: var(--top-tool-height, 50px);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--el-text-color-regular, #606266);
  font-size: var(--top-icon-font-size, 18px);
  line-height: 1;
  cursor: pointer;
}

.market-launcher-button:hover {
  background: var(--top-header-hover-color, #f6f6f6);
}

.market-launcher-icon {
  width: 1em;
  height: 1em;
}

.market-launcher-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  /* 居中而不是贴右上角：市场是「看一眼清单、开关某个插件」的浏览型面板，
     贴着触发它的图标会让人以为它是顶栏的延伸（顶栏菜单）而不是模态框；
     居中 + 遮罩才和「先做决定再关掉」的语义对得上。 */
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: rgb(0 0 0 / 35%);
}

.market-launcher-dialog {
  display: flex;
  flex-direction: column;
  /* 760px 时两列卡片的内容列只剩 160px：标题与徽标互相挤，描述也只剩窄条。
     880px 是「两列卡片仍读得下」的最小值，再窄就该让 CardMatrix 掉成一列。 */
  width: min(880px, 100%);
  /* 视口高度减掉遮罩上下各 24px：居中时 `max-height: 100%` 会顶到边缘，
     圆角与阴影都被裁掉，看起来像贴边而不是浮起来的对话框。 */
  max-height: calc(100vh - 48px);
  border: 1px solid var(--el-border-color, #d5dbe5);
  border-radius: 12px;
  background: var(--el-bg-color-overlay, #fff);
  box-shadow: 0 18px 48px rgb(0 0 0 / 22%);
  color: var(--el-text-color-primary, #172033);
  overflow: hidden;
}

.market-launcher-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter, #ebeef5);
  font-size: 15px;
}

.market-launcher-close,
.market-launcher-close:hover {
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.market-launcher-close:hover {
  background: var(--el-fill-color-light, #f5f7fa);
}

.market-launcher-close svg {
  width: 16px;
  height: 16px;
}

.market-launcher-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

@media (max-width: 767.9px) {
  .market-launcher-overlay {
    padding: 12px 8px;
  }
  .market-launcher-dialog {
    max-height: calc(100vh - 24px);
  }
}
</style>
