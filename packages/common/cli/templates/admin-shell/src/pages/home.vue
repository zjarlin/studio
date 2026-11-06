<script setup lang="ts">
import { computed, inject } from 'vue'
import { ArrowRight, Check, Grid, Monitor, Setting, Tickets } from '@element-plus/icons-vue'
import { appConfig, settings } from '@/config'
import { t } from '@/locales'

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
  <div v-meta:id="'home'" v-meta="{ page: true, name: '首页', path: '/home', componentName: 'ApplicationHome' }" class="home-page">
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
