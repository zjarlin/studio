import { computed, ref } from 'vue'
import {
  LibraryApi,
  LibraryFeatureApi,
  type LibraryFeatureView,
  type LibraryView
} from '../../../../api/studioMetadata'

/**
 * 元数据资源都归属于某个 Library 功能目录（featureId）。
 * 这里统一加载库与功能目录，供各管理页面复用同一份选择状态。
 */
export const useMetadataContext = () => {
  const libraries = ref<LibraryView[]>([])
  const features = ref<LibraryFeatureView[]>([])
  const libraryId = ref<number>()
  const featureId = ref<number>()
  const loading = ref(false)

  const loadLibraries = async () => {
    loading.value = true
    try {
      const page = await LibraryApi.page()
      libraries.value = page.list
    } finally {
      loading.value = false
    }
  }

  const loadFeatures = async (ownerLibraryId: number) => {
    const page = await LibraryFeatureApi.page(ownerLibraryId, 1, 200)
    features.value = page.rows
  }

  const selectLibrary = async (value?: number) => {
    libraryId.value = value
    featureId.value = undefined
    if (value === undefined) {
      features.value = []
      return
    }
    await loadFeatures(value)
    if (features.value.length > 0) {
      featureId.value = features.value[0].id
    }
  }

  /** 依据已选功能目录定位其所属库，用于编辑时回填。 */
  const locateFeature = (targetFeatureId?: number) => {
    if (targetFeatureId === undefined) {
      return
    }
    const owner = libraries.value.find((library) =>
      library.features?.some((feature) => feature.id === targetFeatureId)
    )
    if (owner) {
      libraryId.value = owner.id
      features.value = owner.features
      featureId.value = targetFeatureId
    }
  }

  const hasContext = computed(() => featureId.value !== undefined)

  return {
    libraries,
    features,
    libraryId,
    featureId,
    loading,
    hasContext,
    loadLibraries,
    selectLibrary,
    locateFeature
  }
}
