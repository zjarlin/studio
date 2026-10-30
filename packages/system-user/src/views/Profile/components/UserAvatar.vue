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
import { propTypes } from '@/utils/propTypes'
import { updateUserProfile } from '@/api/system/user/profile'
import { CropperAvatar } from '@/components/Cropper'
import { useUserStore } from '@/store/modules/user'
import { useUpload } from '@ui-kit/components/UploadFile/src/useUpload'
import { UploadRequestOptions } from 'element-plus/es/components/upload/src/upload'
import { resolveApiFileUrl } from '@/utils/filePath'

// TODO 合并到 ProfileUser 组件，减少个人资料页的重复状态。
defineOptions({ name: 'UserAvatar' })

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
