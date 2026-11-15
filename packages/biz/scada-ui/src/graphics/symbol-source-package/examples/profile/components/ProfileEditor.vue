<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { displayName, initials, resolveAvatar, type ProfileData, type ProfileDraft } from '../data/profile'

const props = defineProps<{
  profile: ProfileData
  busy: boolean
  error: string
}>()
const emit = defineEmits<{ submit: [draft: ProfileDraft]; cancel: [] }>()

const draft = reactive({
  nickname: '',
  email: '',
  mobile: '',
  sex: 0
})
const fileInput = ref<HTMLInputElement>()
const preview = ref('')
const avatarFile = ref<File | null>(null)
const avatarRemoved = ref(false)
const validationError = ref('')
const reading = ref(false)

function reset() {
  Object.assign(draft, {
    nickname: props.profile.nickname || '',
    email: props.profile.email || '',
    mobile: props.profile.mobile || '',
    sex: props.profile.sex || 0
  })
  preview.value = resolveAvatar(props.profile.avatar)
  avatarFile.value = null
  avatarRemoved.value = false
  validationError.value = ''
}

watch(() => props.profile, reset, { immediate: true })

async function chooseAvatar(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  validationError.value = ''
  if (file.size > 1024 * 1024) {
    validationError.value = '头像不能超过 1 MB'
    input.value = ''
    return
  }
  if (!/^(?:image\/png|image\/jpeg|image\/webp|image\/svg\+xml|image\/x-icon)$/i.test(file.type)) {
    validationError.value = '头像仅支持 PNG、JPG、WebP、SVG 或 ICO'
    input.value = ''
    return
  }
  reading.value = true
  try {
    preview.value = await readFile(file)
    avatarFile.value = file
    avatarRemoved.value = false
  } catch (error) {
    validationError.value = error instanceof Error ? error.message : '头像读取失败'
  } finally {
    input.value = ''
    reading.value = false
  }
}

function removeAvatar() {
  preview.value = ''
  avatarFile.value = null
  avatarRemoved.value = true
}

function submit() {
  validationError.value = ''
  if (!draft.nickname.trim()) {
    validationError.value = '请输入昵称'
    return
  }
  if (draft.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
    validationError.value = '请输入有效邮箱'
    return
  }
  if (draft.mobile && !/^\d{11}$/.test(draft.mobile.trim())) {
    validationError.value = '手机号应为 11 位数字'
    return
  }
  emit('submit', {
    nickname: draft.nickname.trim(),
    email: draft.email.trim(),
    mobile: draft.mobile.trim(),
    sex: draft.sex,
    avatarFile: avatarFile.value,
    avatarRemoved: avatarRemoved.value
  })
}

function cancel() {
  reset()
  emit('cancel')
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('头像读取失败'))
    reader.onerror = () => reject(new Error('头像读取失败'))
    reader.readAsDataURL(file)
  })
}
</script>

<template>
  <form class="profile-editor" @submit.prevent="submit">
    <div class="avatar-editor">
      <div class="avatar-editor__preview">
        <img v-if="preview" :src="preview" :alt="`${displayName(profile)}的新头像预览`" />
        <span v-else>{{ initials(profile) }}</span>
      </div>
      <div class="avatar-editor__copy">
        <strong>个人头像</strong>
        <p>支持 PNG、JPG、WebP、SVG 或 ICO，最大 1 MB。保存时上传原文件。</p>
        <div class="avatar-editor__actions">
          <input ref="fileInput" class="visually-hidden" type="file" accept=".svg,.png,.jpg,.jpeg,.webp,.ico" :disabled="busy || reading" @change="chooseAvatar" />
          <button type="button" class="button button--soft" :disabled="busy || reading" @click="fileInput?.click()">
            <AppIcon name="upload" :size="14" />{{ reading ? '读取中' : '选择头像' }}
          </button>
          <button v-if="preview" type="button" class="button button--danger-text" :disabled="busy" @click="removeAvatar">
            <AppIcon name="delete" :size="14" />移除
          </button>
        </div>
      </div>
    </div>

    <div class="profile-form-grid">
      <label class="field">
        <span>昵称 <b>*</b></span>
        <div class="field__control"><AppIcon name="user" :size="15" /><input v-model="draft.nickname" maxlength="30" autocomplete="nickname" /></div>
      </label>
      <label class="field">
        <span>邮箱</span>
        <div class="field__control"><AppIcon name="message" :size="15" /><input v-model="draft.email" type="email" maxlength="50" autocomplete="email" placeholder="name@example.com" /></div>
      </label>
      <label class="field">
        <span>手机号</span>
        <div class="field__control"><AppIcon name="phone" :size="15" /><input v-model="draft.mobile" type="tel" maxlength="11" autocomplete="tel" /></div>
      </label>
      <fieldset class="field field--sex">
        <legend>性别</legend>
        <div class="segmented">
          <label :class="{ active: draft.sex === 0 }"><input v-model.number="draft.sex" type="radio" :value="0" />保密</label>
          <label :class="{ active: draft.sex === 1 }"><input v-model.number="draft.sex" type="radio" :value="1" />男</label>
          <label :class="{ active: draft.sex === 2 }"><input v-model.number="draft.sex" type="radio" :value="2" />女</label>
        </div>
      </fieldset>
    </div>

    <div v-if="validationError || error" class="form-message form-message--error" role="alert">
      <AppIcon name="warning" :size="15" />{{ validationError || error }}
    </div>
    <div class="profile-editor__footer">
      <span>资料修改只提交昵称、联系方式、性别和头像。</span>
      <div>
        <button type="button" class="button button--ghost" :disabled="busy" @click="cancel">取消</button>
        <button type="submit" class="button button--primary" :disabled="busy || reading">
          <AppIcon name="check" :size="14" />{{ busy ? '保存中' : '保存修改' }}
        </button>
      </div>
    </div>
  </form>
</template>
