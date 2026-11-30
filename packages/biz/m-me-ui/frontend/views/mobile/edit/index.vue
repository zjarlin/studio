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
    <OkmNavBar title="编辑资料" />

    <!-- 头像：van-uploader 自定义触发区（圆形头像 + 相机角标），after-read 后本地预览。
         静态页不接上传接口，选择图片即替换预览。 -->
    <section class="edit-page__avatar-section" aria-label="头像">
      <component
        :is="VanUploader"
        :max-count="1"
        :deletable="false"
        :after-read="onAfterRead"
        class="edit-page__uploader"
      >
        <button type="button" class="edit-page__avatar" aria-label="更换头像">
          <img v-if="avatarUrl" :src="avatarUrl" alt="用户头像" />
          <component v-else :is="VanIcon" name="manager-o" />
          <span class="edit-page__avatar-badge" aria-hidden="true">
            <component :is="VanIcon" name="photograph" />
          </span>
        </button>
      </component>
      <p class="edit-page__avatar-hint">点击头像更换</p>
    </section>

    <!-- 资料表单：昵称 / 邮箱 / 手机号。 -->
    <component :is="VanCellGroup" inset class="edit-page__form">
      <component
        :is="VanField"
        v-model="form.nickname"
        label="昵称"
        placeholder="请输入用户昵称"
        maxlength="20"
        clearable
        required
      />
      <component
        :is="VanField"
        v-model="form.email"
        label="邮箱"
        type="email"
        placeholder="请输入邮箱"
        clearable
      />
      <component
        :is="VanField"
        v-model="form.phone"
        label="手机号"
        type="tel"
        maxlength="11"
        placeholder="请输入手机号"
        clearable
      />
    </component>

    <div class="edit-page__actions">
      <component
        :is="VanButton"
        round
        block
        type="primary"
        :disabled="!form.nickname.trim()"
        @click="onSave"
      >
        保存
      </component>
      <!-- 静态页：onSave 仅本地占位，接口联调时替换为用户资料更新请求。 -->
    </div>
  </main>
</template>

<script setup lang="ts">
import { reactive, ref, resolveComponent } from 'vue'
import OkmNavBar from '@zjarlin/components/mobile-components/okm-nav-bar/index.vue'

defineOptions({ name: 'ProfileEditMobile' })

// vant 由宿主全局注册（与 MyPage 同一探测模式），包内不 import 'vant'。
const VanIcon = resolveComponent('van-icon')
const VanUploader = resolveComponent('van-uploader')
const VanCellGroup = resolveComponent('van-cell-group')
const VanField = resolveComponent('van-field')
const VanButton = resolveComponent('van-button')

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
