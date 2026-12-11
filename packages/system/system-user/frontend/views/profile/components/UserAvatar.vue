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


import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { UserProfileService } from '@zjarlin/system-user-ui/shared'
import { propTypes } from '@zjarlin/ui-foundation/vue/propTypes'
import { accountState } from '@zjarlin/system-auth/account'
import { CropperAvatar } from '@zjarlin/ui-uploader/cropper'
import { useUpload, type UploadResponse } from '@zjarlin/ui-uploader/useUpload'
import type { UploadRequestOptions } from 'element-plus/es/components/upload/src/upload'
import { resolveApiFileUrl } from '@zjarlin/system-file-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const profile = useService(UserProfileService)

// TODO 合并到 ProfileUser 组件，减少个人资料页的重复状态。
defineOptions({ name: 'UserAvatar' })


const props = defineProps({
  img: propTypes.string.def('')
})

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

  // 关闭弹窗，并同步页头读取的账号资料。
  cropperRef.value.close()
  if (accountState.profile) {
    accountState.profile.avatar = avatar
  }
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
