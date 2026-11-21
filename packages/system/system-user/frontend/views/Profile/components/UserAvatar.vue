<template>
  <div class="change-avatar">
    <CropperAvatar
      ref="cropperRef"
      :btnProps="{ preIcon: 'ant-design:cloud-upload-outlined' }"
      :showBtn="false"
      :value="resolvedImg"
      width="120px"
      @change="handelUpload"
    />
  </div>
</template>
<script lang="ts" setup>
import { inject } from 'vue'

import { propTypes } from '@ui-kit/utils/propTypes'
import { hostComponent, useUserStore } from '@ui-kit/host'
import { useUpload, type UploadResponse } from '@ui-kit/components/UploadFile/src/useUpload'
import type { UploadRequestOptions } from 'element-plus/es/components/upload/src/upload'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { resolveApiFileUrl } from '@ui-kit/utils/file-path'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { profile } = resolveSystemServices(inject)

// TODO 合并到 ProfileUser 组件，减少个人资料页的重复状态。
defineOptions({ name: 'UserAvatar' })

// 头像裁剪弹窗由宿主注册（实现含各应用的裁剪/上传细节）。
const CropperAvatar = hostComponent('CropperAvatar')

const props = defineProps({
  img: propTypes.string.def('')
})

const userStore = useUserStore()
const resolvedImg = computed(() => resolveApiFileUrl(props.img))

const cropperRef = ref()
const handelUpload = async ({ data }) => {
  const { httpRequest } = useUpload()
  const response = (await httpRequest({
    file: data,
    filename: 'avatar.png'
  } as UploadRequestOptions)) as UploadResponse
  const avatar = response.data
  if (!avatar) return
  await profile.updateUserProfile({ avatar })

  // 关闭弹窗，并更新 userStore
  cropperRef.value.close()
  await userStore.setUserAvatarAction?.(avatar)
}
</script>

<style lang="scss" scoped>
.change-avatar {
  img {
    display: block;
    margin-bottom: 15px;
    border-radius: 50%;
  }
}
</style>
