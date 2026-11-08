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
import { propTypes } from '@ui-kit/utils/propTypes'
import { updateUserProfile } from '@zjarlin/system-api/system/user/profile'
import { hostComponent, useUserStore } from '@ui-kit/host'
import { useUpload } from '@ui-kit/components/UploadFile/src/useUpload'
import { UploadRequestOptions } from 'element-plus/es/components/upload/src/upload'
import { resolveApiFileUrl } from '@ui-kit/utils/file-path'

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
  const avatar = ((await httpRequest({
    file: data,
    filename: 'avatar.png',
  } as UploadRequestOptions)) as unknown as { data: string }).data
  await updateUserProfile({ avatar })

  // 关闭弹窗，并更新 userStore
  cropperRef.value.close()
  await userStore.setUserAvatarAction(avatar)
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
