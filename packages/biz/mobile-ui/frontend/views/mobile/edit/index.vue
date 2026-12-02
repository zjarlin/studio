<template>
  <main
    v-meta="{
      name: '编辑资料',
      path: '/m/edit',
      parentName: '移动端',
      parent: '/m',
      hidden: true,
      mobileScreen: true
    }"
    class="edit-page"
  >
    <OkmNavBar :title="t('title')" />

    <!-- 头像：van-uploader 自定义触发区（圆形头像 + 相机角标），after-read 后本地预览。
         静态页不接上传接口，选择图片即替换预览。 -->
    <section class="edit-page__avatar-section" :aria-label="t('avatarSection')">
      <van-uploader
        :max-count="1"
        :deletable="false"
        :after-read="onAfterRead"
        class="edit-page__uploader"
      >
        <button type="button" class="edit-page__avatar" :aria-label="t('changeAvatar')">
          <img v-if="avatarUrl" :src="avatarUrl" :alt="t('avatarSection')" />
          <van-icon v-else name="manager-o" />
          <span class="edit-page__avatar-badge" aria-hidden="true">
            <van-icon name="photograph" />
          </span>
        </button>
      </van-uploader>
      <p class="edit-page__avatar-hint">{{ t('avatarHint') }}</p>
    </section>

    <!-- 资料表单：昵称 / 邮箱 / 手机号。 -->
    <van-cell-group inset class="edit-page__form">
      <van-field
        v-model="form.nickname"
        :label="t('nickname')"
        :placeholder="t('nicknamePlaceholder')"
        maxlength="20"
        clearable
        required
      />
      <van-field
        v-model="form.email"
        :label="t('email')"
        type="email"
        :placeholder="t('emailPlaceholder')"
        clearable
      />
      <van-field
        v-model="form.phone"
        :label="t('phone')"
        type="tel"
        maxlength="11"
        :placeholder="t('phonePlaceholder')"
        clearable
      />
    </van-cell-group>

    <div class="edit-page__actions">
      <van-button
        round
        block
        type="primary"
        :disabled="!form.nickname.trim()"
        @click="onSave"
      >
        {{ t('save') }}
      </van-button>
      <!-- 静态页：onSave 仅本地占位，接口联调时替换为用户资料更新请求。 -->
    </div>
  </main>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import OkmNavBar from '@zjarlin/components/mobile-components/okm-nav-bar/index.vue'
import { editPageMessages } from './messages'

// 局部词条作用域：与 me 页同一模式，页面词条不进全局命名空间。
const { t } = useI18n({ useScope: 'local', messages: editPageMessages })

defineOptions({ name: 'ProfileEditMobile' })

// vant 组件（van-uploader / van-cell-group / van-field / van-button / van-icon）
// 走全局注册（mobile-ui/di.ts 的 app.use(Vant)），页面直接写标签，不局部导入。

// 静态占位数据：接入接口后改为「从会话资料回填」。
const form = reactive({
    nickname: '演示用户',
    email: '',
    phone: '',
})

/** 头像本地预览地址（uploader 的 content 为 dataURL），静态页不上传。 */
const avatarUrl = ref('')

function onAfterRead(file: { file?: File; content?: string }) {
    avatarUrl.value = file.content ?? ''
}

function onSave() {
    // TODO 接口联调：提交 form 与头像文件。
}
</script>

<style scoped>
.edit-page {
    display: flex;
    width: 100%;
    max-width: 480px;
    min-height: 100%;
    margin-inline: auto;
    flex-direction: column;
    background: #f5f6f8;
    color: #333;
    font-family: var(--van-base-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
}

.edit-page__avatar-section {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 28px 0 12px;
}

/* 压掉 van-uploader 默认的预览边距，让圆形头像自己当触发区。 */
.edit-page__uploader :deep(.van-uploader__wrapper) {
    display: block;
}

.edit-page__avatar {
    position: relative;
    display: grid;
    width: 72px;
    height: 72px;
    padding: 0;
    place-items: center;
    overflow: hidden;
    border: none;
    border-radius: 50%;
    background: #e3ebfa;
    color: #4d7ff0;
    font-size: 34px;
    cursor: pointer;
}

.edit-page__avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.edit-page__avatar-badge {
    position: absolute;
    right: 0;
    bottom: 0;
    display: grid;
    width: 26px;
    height: 26px;
    place-items: center;
    border-radius: 50%;
    background: #4d7ff0;
    color: #fff;
    font-size: 13px;
}

.edit-page__avatar-hint {
    margin: 8px 0 0;
    color: #969799;
    font-size: 12px;
}

.edit-page__form {
    margin-top: 4px;
}

.edit-page__actions {
    padding: 32px 36px max(24px, env(safe-area-inset-bottom));
}
</style>
