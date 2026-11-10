import { computed, ref } from 'vue'
import { useDeviceCategory } from '@iot/features/device-category/model'

export const useFixedDeviceCategory = (legacyFamily: string, fallbackLabel = '') => {
  const { getDeviceCategoryIdByLegacyFamily, getDeviceCategoryLabel, getLegacyDeviceFamilyByCategory } =
    useDeviceCategory()

  const categoryId = ref<number | string>('')

  const categoryLabel = computed(() => {
    return (
      getDeviceCategoryLabel({
        categoryId: categoryId.value
      }) || fallbackLabel
    )
  })

  const ensureCategory = async () => {
    if (categoryId.value !== '' && categoryId.value !== undefined && categoryId.value !== null) {
      return categoryId.value
    }
    categoryId.value = (await getDeviceCategoryIdByLegacyFamily(legacyFamily)) || ''
    return categoryId.value
  }

  const applyCategoryFilter = async <T extends Record<string, any>>(target: T) => {
    target.categoryId = await ensureCategory()
    if ('deviceFamily' in target) {
      delete target.deviceFamily
    }
    return target
  }

  const applyLegacyFamily = async <T extends Record<string, any>>(target: T) => {
    if (!target.categoryId) {
      target.categoryId = await ensureCategory()
    } else {
      categoryId.value = target.categoryId
    }
    target.deviceFamily = getLegacyDeviceFamilyByCategory(target) || legacyFamily
    return target
  }

  return {
    categoryId,
    categoryLabel,
    ensureCategory,
    applyCategoryFilter,
    applyLegacyFamily
  }
}
