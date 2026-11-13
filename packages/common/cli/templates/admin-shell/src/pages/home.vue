<script setup lang="ts">
import { computed, inject } from 'vue'
import { ArrowRight, Check, Grid, Monitor, Setting, Tickets } from '@element-plus/icons-vue'
import { appConfig, settings } from '@/config'
import { t } from '@/locales'

defineOptions({ name: 'ApplicationHome' })

const appTitle = computed(() => settings.title.trim() || appConfig.title)
const openSettings = inject<() => void>('openSettings')
const entries = [
  {
    path: '/system/user',
    title: 'app.system',
    description: 'home.systemDescription',
    icon: Setting,
    tone: 'blue'
  },
  {
    path: '/infra/config',
    title: 'app.infra',
    description: 'home.infraDescription',
    icon: Monitor,
    tone: 'teal'
  },
  {
    path: '/examples/crud',
    title: 'examples.crud.title',
    description: 'home.crudDescription',
    icon: Grid,
    tone: 'blue'
  },
  {
    path: '/examples/tree-table',
    title: 'examples.treeTable.title',
    description: 'home.treeDescription',
    icon: Tickets,
    tone: 'teal'
  }
]
</script>

<template>
  <div v-meta="{ name: '首页' }" class="home-page">
    <section class="welcome-panel">
      <div>
        <p class="welcome-eyebrow">{{ t('home.eyebrow') }} / {{ appTitle }}</p>
        <h1>{{ t('home.title') }}<span class="welcome-dot">.</span></h1>
        <p class="welcome-description">{{ t('home.description') }}</p>
        <div class="welcome-status">
          <ElIcon><Check /></ElIcon>{{ t('home.ready') }}
        </div>
      </div>
      <div class="welcome-illustration" aria-hidden="true">
        <div class="illustration-orbit" />
        <div class="illustration-window">
          <span /><span /><span />
          <div class="illustration-line" />
          <div class="illustration-panels"><i /><i /><i /></div>
          <div class="illustration-line short" />
        </div>
        <div class="illustration-check">
          <ElIcon><Check /></ElIcon>
        </div>
      </div>
    </section>

    <section>
      <div class="section-heading">
        <div>
          <h2>{{ t('home.quickStart') }}</h2>
          <p>{{ t('home.quickStartDescription') }}</p>
        </div>
      </div>
      <div class="quick-entry-grid">
        <RouterLink v-for="entry in entries" :key="entry.path" :to="entry.path" class="quick-entry">
          <div class="entry-icon" :class="entry.tone">
            <ElIcon><component :is="entry.icon" /></ElIcon>
          </div>
          <h3>{{ t(entry.title) }}</h3>
          <p>{{ t(entry.description) }}</p>
          <span class="entry-link"
            >{{ t('home.open') }}<ElIcon><ArrowRight /></ElIcon
          ></span>
        </RouterLink>
        <button class="quick-entry" @click="openSettings?.()">
          <div class="entry-icon violet">
            <ElIcon><Setting /></ElIcon>
          </div>
          <h3>{{ t('app.settings') }}</h3>
          <p>{{ t('home.settingsDescription') }}</p>
          <span class="entry-link"
            >{{ t('home.customize') }}<ElIcon><ArrowRight /></ElIcon
          ></span>
        </button>
      </div>
    </section>

    <section class="workspace-tips">
      <div class="workspace-tips-heading">
        <span class="tip-icon"
          ><ElIcon><Monitor /></ElIcon
        ></span>
        <h2>{{ t('home.customizeDescription') }}</h2>
      </div>
      <div class="tip-grid">
        <div>
          <h3>{{ t('home.navigationTitle') }}</h3>
          <p>{{ t('home.navigationDescription') }}</p>
        </div>
        <div>
          <h3>{{ t('home.ready') }}</h3>
          <p>{{ t('home.readyDescription') }}</p>
        </div>
        <div>
          <h3>{{ t('home.preferenceTitle') }}</h3>
          <p>{{ t('home.preferenceDescription') }}</p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* 首页的引导图形使用 CSS，避免把宿主业务品牌图片带入模板。 */
.home-page {
  max-width: 1440px;
  margin: 0 auto;
}

.welcome-panel {
  position: relative;
  overflow: hidden;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 32px 36px;
  border-radius: 10px;
  background: linear-gradient(110deg, var(--panel-bg-color), var(--el-color-primary-light-9));
  border: 1px solid var(--panel-border-color);
}

.welcome-eyebrow {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  letter-spacing: 1px;
  margin-bottom: 17px;
}

.welcome-panel h1 {
  font-size: 32px;
  font-weight: 650;
  letter-spacing: 1px;
}

.welcome-dot {
  color: var(--el-color-primary);
  padding-left: 3px;
}

.welcome-description {
  color: var(--el-text-color-secondary);
  margin-top: 13px;
  line-height: 1.8;
}

.welcome-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 24px;
  color: var(--el-color-primary);
  font-size: 12px;
}

.welcome-status .el-icon {
  border-radius: 50%;
  background: var(--el-color-primary-light-8);
  padding: 3px;
  width: 20px;
  height: 20px;
}

.welcome-illustration {
  position: relative;
  width: 230px;
  height: 175px;
  margin-right: 12px;
  flex-shrink: 0;
}

.illustration-orbit {
  position: absolute;
  width: 174px;
  height: 174px;
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 50%;
  left: 15px;
  transform: rotate(-20deg);
}

.illustration-orbit::after {
  content: '';
  position: absolute;
  inset: 18px;
  border: 1px dashed var(--el-color-primary-light-7);
  border-radius: 50%;
}

.illustration-window {
  position: absolute;
  top: 31px;
  left: 12px;
  width: 193px;
  height: 123px;
  background: var(--panel-bg-color);
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 10px;
  padding: 15px;
  transform: rotate(-7deg);
  box-shadow: 0 16px 40px #0015290a;
}

.illustration-window > span {
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  margin-right: 3px;
  background: var(--el-color-primary-light-5);
}

.illustration-line {
  height: 6px;
  width: 110px;
  background: var(--el-fill-color-dark);
  border-radius: 3px;
  margin-top: 13px;
}

.illustration-line.short {
  width: 65px;
  margin-top: 9px;
}

.illustration-panels {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.illustration-panels i {
  flex: 1;
  height: 30px;
  border-radius: 4px;
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-8);
}

.illustration-check {
  position: absolute;
  right: 4px;
  bottom: 11px;
  display: grid;
  place-items: center;
  width: 45px;
  height: 45px;
  font-size: 27px;
  color: #fff;
  background: var(--el-color-primary);
  border: 5px solid var(--panel-bg-color);
  border-radius: 12px;
  transform: rotate(9deg);
}

.section-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 30px 0 18px;
}

.section-heading h2 {
  font-size: 18px;
  font-weight: 650;
}

.section-heading p {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  margin-top: 8px;
}

.quick-entry-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
}

.quick-entry {
  display: block;
  padding: 25px;
  text-align: left;
  color: var(--el-text-color-primary);
  background: var(--panel-bg-color);
  border: 1px solid var(--panel-border-color);
  border-radius: 8px;
  transition:
    border-color 0.2s,
    transform 0.2s,
    box-shadow 0.2s;
}

.quick-entry:hover {
  border-color: var(--el-color-primary-light-5);
  transform: translateY(-2px);
  box-shadow: 0 6px 18px #00152906;
}

.entry-icon {
  display: grid;
  place-items: center;
  width: 43px;
  height: 43px;
  margin-bottom: 20px;
  font-size: 23px;
  border-radius: 10px;
}

.entry-icon.blue {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.entry-icon.teal {
  background: #14b8a614;
  color: #0e9f8f;
}

.entry-icon.violet {
  background: #8b5cf614;
  color: #8b5cf6;
}

.quick-entry h3 {
  font-size: 16px;
  font-weight: 600;
}

.quick-entry p {
  min-height: 44px;
  margin-top: 11px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.75;
}

.entry-link {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--el-color-primary);
  font-size: 12px;
  margin-top: 24px;
}

.workspace-tips {
  margin-top: 24px;
  padding: 24px 28px;
  border: 1px solid var(--panel-border-color);
  background: var(--panel-bg-color);
  border-radius: 8px;
}

.workspace-tips-heading {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 23px;
}

.workspace-tips-heading h2 {
  font-size: 14px;
  font-weight: 600;
}

.tip-icon {
  display: flex;
  font-size: 20px;
  color: var(--el-color-primary);
}

.tip-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 28px;
}

.tip-grid h3 {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
}

.tip-grid p {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.8;
}

@media (min-width: 768px) and (max-width: 1100px) {
  .welcome-illustration {
    width: 170px;
    margin-right: 0;
    transform: scale(0.85);
    transform-origin: right center;
  }
  .quick-entry {
    padding: 20px;
  }
}

@media (max-width: 767px) {
  .welcome-panel {
    padding: 26px 24px;
  }
  .welcome-panel h1 {
    font-size: 28px;
  }
  .welcome-illustration {
    display: none;
  }
  .quick-entry-grid,
  .tip-grid {
    grid-template-columns: 1fr;
    gap: 14px;
  }
  .quick-entry {
    padding: 22px;
  }
  .quick-entry p {
    min-height: 0;
  }
  .entry-icon {
    margin-bottom: 16px;
  }
  .entry-link {
    margin-top: 16px;
  }
  .workspace-tips {
    padding: 22px;
  }
  .tip-grid {
    gap: 22px;
  }
}
</style>
