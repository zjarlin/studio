<template>
  <main
    v-meta="{
      name: '编辑资料',
      parentName: '移动端',
    }"
    class="edit-page"
  >
    <OkmNavBar :title="t('title')" />

    <!-- 头像：选择后先本地预览，保存时先上传文件再提交资料。 -->
    <section class="edit-page__avatar-section" :aria-label="t('avatarSection')">
      <van-uploader
        :max-count="1"
        :deletable="false"
        :disabled="saving"
        :after-read="onAfterRead"
        class="edit-page__uploader"
      >
        <button type="button" class="edit-page__avatar" :aria-label="t('changeAvatar')">
          <img v-if="avatarSrc" :src="avatarSrc" :alt="t('avatarSection')" />
          <van-icon v-else name="manager-o" />
          <span class="edit-page__avatar-badge" aria-hidden="true">
            <van-icon name="photograph" />
          </span>
        </button>
      </van-uploader>
      <p class="edit-page__avatar-hint">{{ t('avatarHint') }}</p>
    </section>

    <!-- 资料表单：昵称 / 邮箱 / 手机号 / 性别。 -->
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
        v-model="form.mobile"
        :label="t('phone')"
        type="tel"
        maxlength="11"
        :placeholder="t('phonePlaceholder')"
        clearable
      />
      <van-field :label="t('sex')" class="edit-page__sex-field">
        <template #input>
          <van-radio-group v-model="form.sex" class="edit-page__sex-options">
            <van-radio :name="1">{{ t('male') }}</van-radio>
            <van-radio :name="2">{{ t('female') }}</van-radio>
          </van-radio-group>
        </template>
      </van-field>
    </van-cell-group>

    <p v-if="feedback" class="edit-page__feedback edit-page__feedback--error">
      {{ feedback }}
    </p>

    <div class="edit-page__actions">
      <van-button
        round
        block
        type="primary"
        :loading="saving"
        :disabled="!canSave"
        @click="onSave"
      >
        {{ saving ? t('saving') : t('save') }}
      </van-button>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { showSuccessToast } from 'vant'
import OkmNavBar from '@zjarlin/components/mobile-components/okm-nav-bar/index.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { resolveApiFileUrl } from '@zjarlin/system-file-ui/shared'
import { useUserStore } from '@ui-kit/host'
import { UploadFileApi } from '@zjarlin/ui-kit/shared/upload'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import type {
  ProfileVO,
  UserProfileUpdateReqVO
} from '@ui-kit/system-services/system/user/profile'
import { editPageMessages } from './messages'

// 局部词条作用域：与 me 页同一模式，页面词条不进全局命名空间。
const { t } = useI18n({ useScope: 'local', messages: editPageMessages })

defineOptions({ name: 'ProfileEditMobile', layout: 'mobile' })

// vant 组件（van-uploader / van-cell-group / van-field / van-radio / van-radio-group /
// van-button / van-icon）走全局注册（mobile-ui/di.ts），页面直接写标签，不局部导入。

// 与 PC 端个人中心 BasicInfo 使用同一组 profile 接口。
const { profile } = resolveSystemServices()
const userStore = useUserStore()
const uploadFileApi = useService(UploadFileApi)

const form = reactive({
    nickname: '',
    email: '',
    mobile: '',
    sex: 0,
    avatar: '',
})

const saving = ref(false)
const feedback = ref('')

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const MOBILE_PATTERN = /^1[3-9]\d{9}$/
const canSave = computed(() => {
    const email = form.email.trim()
    const mobile = form.mobile.trim()
    return (
        !saving.value &&
        form.nickname.trim().length > 0 &&
        (email.length === 0 || EMAIL_PATTERN.test(email)) &&
        (mobile.length === 0 || MOBILE_PATTERN.test(mobile))
    )
})

/** 头像预览地址：选中新文件时是本地 dataURL，否则是后端返回的 avatar。 */
const avatarUrl = ref('')
/** 待上传头像文件；保存时先上传它，再把返回地址写进 profile。 */
const pendingAvatarFile = ref<File | null>(null)
/** 后端返回的 avatar 可能是 `/infra/file/content/{id}`，需按当前 API 基址解析后再给 img。 */
const avatarSrc = computed(() => resolveApiFileUrl(avatarUrl.value))

function applyProfile(value: ProfileVO) {
    form.nickname = value.nickname ?? ''
    form.email = value.email ?? ''
    form.mobile = value.mobile ?? ''
    form.sex = typeof value.sex === 'number' ? value.sex : 0
    form.avatar = value.avatar ?? ''
    avatarUrl.value = form.avatar
    pendingAvatarFile.value = null
}

async function loadProfile() {
    try {
        applyProfile(await profile.getUserProfile())
    } catch (error) {
        console.warn('加载用户资料失败', error)
        feedback.value = t('loadFailed')
    }
}

function onAfterRead(file: { file?: File; content?: string }) {
    if (file.file) pendingAvatarFile.value = file.file
    avatarUrl.value = file.content ?? ''
}

/** 保存前先把用户新选的头像上传到文件服务，再把返回地址写进 profile。 */
async function uploadPendingAvatar(): Promise<void> {
    const file = pendingAvatarFile.value
    if (!file) return
    const response = await uploadFileApi.updateFile({ file })
    const avatar = response.data
    if ((response.code !== undefined && response.code !== 0) || !avatar) {
        throw new Error('头像上传未返回有效地址')
    }
    form.avatar = avatar
    pendingAvatarFile.value = null
}

async function onSave() {
    if (!canSave.value) return
    saving.value = true
    feedback.value = ''
    try {
        try {
            await uploadPendingAvatar()
        } catch (error) {
            console.warn('上传头像失败', error)
            feedback.value = t('avatarUploadFailed')
            return
        }

        const data: UserProfileUpdateReqVO = {
            nickname: form.nickname.trim(),
            email: form.email.trim(),
            mobile: form.mobile.trim(),
            sex: form.sex,
            avatar: form.avatar,
        }
        await profile.updateUserProfile(data)

        const updated = await profile.getUserProfile()
        applyProfile(updated)
        if (updated.nickname) {
            await userStore.setUserNicknameAction?.(updated.nickname)
        }
        showSuccessToast(t('saveSuccess'))
    } catch (error) {
        console.warn('保存用户资料失败', error)
        feedback.value = t('saveFailed')
    } finally {
        saving.value = false
    }
}

onMounted(() => {
    void loadProfile()
})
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

.edit-page__sex-options {
    display: flex;
    gap: 20px;
}

.edit-page__feedback {
    margin: 12px 16px 0;
    font-size: 12px;
    text-align: center;
}

.edit-page__feedback--error {
    color: #ee0a24;
}

.edit-page__actions {
    padding: 32px 36px max(24px, env(safe-area-inset-bottom));
}
</style>
