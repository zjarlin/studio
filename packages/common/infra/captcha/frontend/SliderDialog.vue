<script setup lang="ts">
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ElButton, ElDialog } from 'element-plus'
import { ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { CaptchaService } from '../shared/index.js'

const captcha = useService(CaptchaService)
const { t } = useI18n({
    useScope: 'local', fallbackLocale: 'zh-CN', messages: {
        'zh-CN': {
            title: '滑块验证', slide: '拖动滑块，使拼图与缺口重合', image: '验证码图片',
            cancel: '取消', refresh: '换一张', verify: '验证', expired: '验证码已过期，请重试。',
            missed: '验证未通过，请重新对齐拼图。',
        }
    }
})
const emit = defineEmits<{ verified: []; cancel: [] }>()
const challenge = shallowRef(captcha.issue())
const offset = ref(0)
const message = ref('')
const piece = 'M0 0h10a6 6 0 1 1 12 0h10v10a6 6 0 1 1 0 12v10H0z'

function refresh(errorKey = '') {
    challenge.value = captcha.issue()
    offset.value = 0
    message.value = errorKey
}

function verify() {
    const result = challenge.value.check(offset.value)
    if (result === 'matched') {
        emit('verified')
        return
    }
    refresh(result)
}
</script>

<template>
    <el-dialog :model-value="true" :title="t('title')" width="min(390px, calc(100vw - 32px))" align-center
        append-to-body :close-on-click-modal="false" @update:model-value="emit('cancel')">
        <p>{{ t('slide') }}</p>
        <svg viewBox="0 0 310 120" class="board" role="img" :aria-label="t('image')">
            <rect width="310" height="120" fill="#e5f3f5" />
            <path d="M0 83 55 44 89 67 136 26 181 76 240 42 310 82V120H0z" fill="#95bec2" />
            <path d="M0 99Q67 73 140 97t170-9v32H0z" fill="#52858e" />
            <path :d="piece" :transform="`translate(${challenge.target} ${challenge.height})`" fill="#294a52"
                stroke="white" />
            <path :d="piece" :transform="`translate(${offset} ${challenge.height})`" fill="#e4ae4f" stroke="#694917" />
        </svg>
        <input v-model.number="offset" class="slider" type="range" min="0" max="269" step="1" :aria-label="t('slide')"
            @keyup.enter="verify" />
        <p v-if="message" role="alert">{{ t(message) }}</p>
        <template #footer>
            <el-button @click="emit('cancel')">{{ t('cancel') }}</el-button>
            <el-button @click="refresh()">{{ t('refresh') }}</el-button>
            <el-button type="primary" :disabled="offset === 0" @click="verify">{{ t('verify') }}</el-button>
        </template>
    </el-dialog>
</template>

<style scoped>
.board,
.slider {
    display: block;
    width: 100%;
}

.slider {
    margin: 12px 0 0;
    accent-color: var(--el-color-primary);
}
</style>
