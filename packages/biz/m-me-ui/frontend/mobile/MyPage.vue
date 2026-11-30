<script setup lang="ts">
import { resolveComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import MobileLogoutButton from '@ui-kit/features/account/mobile/MobileLogoutButton.vue'
import { myPageMessages } from './messages'

const { t } = useI18n({ useScope: 'local', messages: myPageMessages })
const VanIcon = resolveComponent('van-icon')
const VanNavBar = resolveComponent('van-nav-bar')
const router = useRouter()

/** 跳转移动端编辑资料页（v-meta 声明在 views/mobile/edit/index.vue）。 */
function goEdit() {
    void router.push('/m/edit')
}

const shortcuts = [
    { icon: 'todo-list-o', label: 'taskProcessing' },
    { icon: 'orders-o', label: 'maintenanceHistory' },
    { icon: 'records', label: 'reportRecords' },
    { icon: 'question-o', label: 'userGuide' },
] as const

const menuItems = [
    { icon: 'lock', label: 'changePassword', trailing: 'arrow' },
    { icon: 'volume-o', label: 'systemNotices', trailing: 'arrow' },
    { icon: 'chat-o', label: 'feedback', trailing: 'arrow' },
    { icon: 'service-o', label: 'customerService', trailing: 'arrow' },
    { icon: 'user-o', label: 'loginAccount', trailing: 'unbound' },
    { icon: 'delete-o', label: 'clearCache', trailing: '' },
] as const
</script>

<template>
    <main class="my-page">
        <header class="my-page__hero">
            <component :is="VanNavBar" :title="t('title')" :border="false" safe-area-inset-top />

            <section class="my-page__identity" :aria-label="t('profile')">
                <div class="my-page__avatar" aria-hidden="true">
                    <component :is="VanIcon" name="manager-o" />
                </div>
                <div class="my-page__details">
                    <strong class="my-page__name">{{ t('displayName') }}</strong>
                    <p>{{ t('employeeId') }}：{{ t('placeholder') }}</p>
                    <p>{{ t('department') }}：{{ t('placeholder') }}</p>
                    <p>{{ t('contact') }}：{{ t('placeholder') }}</p>
                </div>
                <!-- 「编辑资料」跳转移动端编辑页（m-me-ui/frontend/views/mobile/edit）。 -->
                <div class="my-page__edit" role="button" tabindex="0" @click="goEdit" @keydown.enter="goEdit">
                    <span>{{ t('editProfile') }}</span>
                    <component :is="VanIcon" name="arrow" aria-hidden="true" />
                </div>
            </section>
        </header>

        <section class="my-page__shortcuts" :aria-label="t('quickActions')">
            <div v-for="item in shortcuts" :key="item.label" class="my-page__shortcut">
                <component :is="VanIcon" :name="item.icon" aria-hidden="true" />
                <span>{{ t(item.label) }}</span>
            </div>
        </section>

        <section class="my-page__menu" :aria-label="t('accountSettings')">
            <div v-for="item in menuItems" :key="item.label" class="my-page__menu-item">
                <component :is="VanIcon" :name="item.icon" class="my-page__menu-icon" aria-hidden="true" />
                <span class="my-page__menu-label">{{ t(item.label) }}</span>
                <span v-if="item.trailing === 'unbound'" class="my-page__account-status">
                    {{ t('unbound') }}
                </span>
                <component :is="VanIcon" v-else-if="item.trailing === 'arrow'" name="arrow" class="my-page__arrow"
                    aria-hidden="true" />
            </div>
        </section>

        <div class="my-page__logout-area">
            <MobileLogoutButton />
        </div>
    </main>
</template>

<style scoped>
.my-page {
    display: flex;
    width: 100%;
    max-width: 480px;
    min-height: 100%;
    margin-inline: auto;
    flex-direction: column;
    overflow: hidden;
    background: #f5f6f8;
    color: #333;
    font-family: var(--van-base-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
}

.my-page__hero {
    position: relative;
    overflow: hidden;
    padding-bottom: 48px;
    background: linear-gradient(145deg, #4d7ff0 0%, #72a1f0 70%, #9dbcf4 100%);
    color: #fff;
}

.my-page__hero::before,
.my-page__hero::after {
    position: absolute;
    z-index: 0;
    border-radius: 50%;
    background: rgb(255 255 255 / 8%);
    content: "";
    pointer-events: none;
}

.my-page__hero::before {
    top: 78px;
    right: -54px;
    width: 184px;
    height: 184px;
}

.my-page__hero::after {
    top: 164px;
    left: -56px;
    width: 136px;
    height: 136px;
}

.my-page__hero :deep(.van-nav-bar) {
    position: relative;
    z-index: 1;
    --van-nav-bar-background: transparent;
    --van-nav-bar-title-text-color: #fff;
    --van-nav-bar-title-font-size: 18px;
}

.my-page__identity {
    position: relative;
    z-index: 1;
    display: flex;
    min-width: 0;
    align-items: flex-start;
    gap: 12px;
    padding: 18px 20px 0;
}

.my-page__avatar {
    display: grid;
    width: 58px;
    height: 58px;
    flex: 0 0 58px;
    place-items: center;
    border: 2px solid rgb(255 255 255 / 70%);
    border-radius: 50%;
    background: #dceaff;
    color: #4c80df;
    font-size: 30px;
}

.my-page__details {
    min-width: 0;
    flex: 1;
    padding-top: 1px;
}

.my-page__name {
    display: block;
    margin-bottom: 5px;
    font-size: 16px;
    font-weight: 600;
}

.my-page__details p {
    margin: 0 0 3px;
    color: rgb(255 255 255 / 85%);
    font-size: 12px;
    line-height: 1.45;
}

.my-page__edit {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 3px;
    margin-top: 30px;
    color: rgb(255 255 255 / 92%);
    font-size: 12px;
}

.my-page__shortcuts {
    display: grid;
    min-height: 82px;
    margin: -28px 20px 10px;
    padding: 12px 4px 9px;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    align-items: center;
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 3px 12px rgb(42 83 145 / 8%);
    position: relative;
    z-index: 2;
}

.my-page__shortcut {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    color: #555;
    font-size: 12px;
    white-space: nowrap;
}

.my-page__shortcut :deep(.van-icon) {
    color: #5b95e7;
    font-size: 25px;
}

.my-page__menu {
    margin: 0 20px;
    padding: 2px 14px;
    border-radius: 12px;
    background: #fff;
}

.my-page__menu-item {
    display: flex;
    min-height: 56px;
    align-items: center;
    gap: 13px;
    color: #4d4d4d;
    font-size: 14px;
}

.my-page__menu-icon {
    flex: 0 0 20px;
    color: #555;
    font-size: 18px;
    text-align: center;
}

.my-page__menu-label {
    flex: 1;
}

.my-page__account-status {
    color: #666;
    font-size: 13px;
}

.my-page__arrow {
    color: #c9cdd2;
    font-size: 14px;
}

.my-page__logout-area {
    margin-top: auto;
    padding: 24px 20px max(14px, env(safe-area-inset-bottom));
}
</style>
