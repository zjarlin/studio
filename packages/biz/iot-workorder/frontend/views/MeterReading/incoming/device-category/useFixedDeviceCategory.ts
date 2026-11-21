import { computed, ref } from 'vue'
import { useDeviceCategory } from './model'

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

  // 目标对象是页面自己的查询/表单模型（`Record<string, any>` 的自有字段），
  // 这里只补分类相关的两个键，不引入第二份模型定义。
  const applyCategoryFilter = async <T extends Record<string, any>>(target: T): Promise<T> => {
    const patched = target as Record<string, any>
    patched.categoryId = await ensureCategory()
    if ('deviceFamily' in patched) {
      delete patched.deviceFamily
    }
    return target
  }

  const applyLegacyFamily = async <T extends Record<string, any>>(target: T): Promise<T> => {
    const patched = target as Record<string, any>
    if (!patched.categoryId) {
      patched.categoryId = await ensureCategory()
    } else {
      categoryId.value = patched.categoryId as number | string
    }
    patched.deviceFamily = getLegacyDeviceFamilyByCategory(patched) || legacyFamily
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
