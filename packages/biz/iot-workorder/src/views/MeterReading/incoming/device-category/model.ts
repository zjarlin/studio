import { computed, readonly, ref } from 'vue'
import { getDeviceCategorySimpleList } from '@iot-workorder/api/iot/equipment/device-category'

export interface DeviceCategoryItem {
  id: number | string
  name: string
  parentId?: number | string | null
  type?: string | null
  status?: number
  description?: string | null
  children?: DeviceCategoryItem[]
}

export interface LegacyDeviceCategoryOption {
  label: string
  value: string
  categoryId?: number | string
}

const LEGACY_DEVICE_CATEGORY_NAME_MAP: Record<string, string[]> = {
  smokeDetector: ['烟感', '烟感设备', '烟雾报警器', '独立烟感'],
  combustible: ['可燃', '可燃气体', '可燃气体探测器'],
  soundAlarm: ['声光报警器', '声光'],
  manualAlarm: ['手动报警器', '手报', '手动报警'],
  fireHost: ['消防主机', '火灾报警主机', '主机'],
  smokeVideo: ['火花摄像机', '烟火摄像机', '火焰摄像机'],
  electricMeter: ['电表', '电能表'],
  waterMeter: ['水表'],
  cabinet: ['配电柜', '柜体', '智能柜']
}

const deviceCategorySource = ref<DeviceCategoryItem[]>([])
let loadingPromise: Promise<DeviceCategoryItem[]> | null = null

const flattenDeviceCategories = (list: DeviceCategoryItem[] = []): DeviceCategoryItem[] => {
  return list.reduce<DeviceCategoryItem[]>((result, item) => {
    result.push(item)
    if (Array.isArray(item.children) && item.children.length > 0) {
      result.push(...flattenDeviceCategories(item.children))
    }
    return result
  }, [])
}

const flatDeviceCategoryList = computed<DeviceCategoryItem[]>(() => {
  const seen = new Set<string>()
  return flattenDeviceCategories(deviceCategorySource.value).filter((item) => {
    const key = String(item.id)
    if (seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
})

const deviceCategoryMap = computed(() => {
  return new Map(flatDeviceCategoryList.value.map((item) => [String(item.id), item]))
})

const normalizeCategoryName = (name?: string | null) => String(name || '').trim()

const pickLeafCategoryName = (categories?: string | null) => {
  const parts = String(categories || '')
    .split(/[>/]/)
    .map((item) => item.trim())
    .filter(Boolean)
  return parts.at(-1) || ''
}

const normalizeCategoryPath = (categories?: string | null) => {
  return String(categories || '')
    .split(/[>/]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .join(' / ')
}

export const ensureDeviceCategoryList = async (force = false) => {
  if (!force && flatDeviceCategoryList.value.length > 0) {
    return flatDeviceCategoryList.value
  }
  if (!loadingPromise || force) {
    loadingPromise = Promise.resolve(getDeviceCategorySimpleList())
      .then((list) => {
        deviceCategorySource.value = Array.isArray(list) ? list : []
        return deviceCategorySource.value
      })
      .finally(() => {
        loadingPromise = null
      })
  }
  await loadingPromise
  return flatDeviceCategoryList.value
}

export const getDeviceCategoryById = (categoryId?: number | string | null) => {
  if (categoryId === null || categoryId === undefined || categoryId === '') {
    return undefined
  }
  return deviceCategoryMap.value.get(String(categoryId))
}

export const getDeviceCategoryLabel = (payload?: {
  categoryId?: number | string | null
  categoryName?: string | null
  categories?: string | null
  deviceFamily?: string | null
}) => {
  const category = getDeviceCategoryById(payload?.categoryId)
  if (category?.name) {
    return category.name
  }
  const directName = normalizeCategoryName(payload?.categoryName)
  if (directName) {
    return directName
  }
  const leafName = pickLeafCategoryName(payload?.categories)
  if (leafName) {
    return leafName
  }
  return normalizeCategoryName(payload?.deviceFamily)
}

export const getDeviceCategoryBreadcrumbLabel = (payload?: {
  categoryId?: number | string | null
  categoryName?: string | null
  categories?: string | null
  deviceFamily?: string | null
}) => {
  const category = getDeviceCategoryById(payload?.categoryId)
  if (category?.name) {
    const path: string[] = []
    const visited = new Set<string>()
    let current: DeviceCategoryItem | undefined = category

    while (current?.name) {
      const id = String(current.id)
      if (visited.has(id)) {
        break
      }
      visited.add(id)
      path.unshift(current.name)
      current = getDeviceCategoryById(current.parentId)
    }

    if (path.length > 0) {
      return path.join(' / ')
    }
  }

  const categoryPath = normalizeCategoryPath(payload?.categories)
  if (categoryPath) {
    return categoryPath
  }

  return getDeviceCategoryLabel(payload)
}

export const getLegacyDeviceFamilyByCategoryName = (categoryName?: string | null) => {
  const normalizedName = normalizeCategoryName(categoryName)
  if (!normalizedName) {
    return ''
  }
  return (
    Object.entries(LEGACY_DEVICE_CATEGORY_NAME_MAP).find(([, categoryNames]) =>
      categoryNames.some((item) => normalizeCategoryName(item) === normalizedName)
    )?.[0] || ''
  )
}

export const getLegacyDeviceFamilyByCategory = (payload?: {
  categoryId?: number | string | null
  categoryName?: string | null
  categories?: string | null
}) => {
  return getLegacyDeviceFamilyByCategoryName(getDeviceCategoryLabel(payload))
}

export const getDeviceCategoryIdByNames = async (categoryNames: string[]) => {
  const normalizedNames = categoryNames.map((item) => normalizeCategoryName(item)).filter(Boolean)
  if (normalizedNames.length === 0) {
    return undefined
  }
  const list = await ensureDeviceCategoryList()
  return list.find((item) => normalizedNames.includes(normalizeCategoryName(item.name)))?.id
}

export const getDeviceCategoryIdByLegacyFamily = async (legacyFamily: string) => {
  return getDeviceCategoryIdByNames(LEGACY_DEVICE_CATEGORY_NAME_MAP[legacyFamily] || [])
}

export const getLegacyDeviceCategoryOptions = async (legacyFamilies?: string[]) => {
  const families = (legacyFamilies && legacyFamilies.length > 0
    ? legacyFamilies
    : Object.keys(LEGACY_DEVICE_CATEGORY_NAME_MAP)
  ).filter(Boolean)

  const options: LegacyDeviceCategoryOption[] = []
  for (const legacyFamily of families) {
    const categoryId = await getDeviceCategoryIdByLegacyFamily(legacyFamily)
    const label =
      getDeviceCategoryLabel({ categoryId }) ||
      LEGACY_DEVICE_CATEGORY_NAME_MAP[legacyFamily]?.[0] ||
      legacyFamily
    options.push({
      label,
      value: legacyFamily,
      categoryId
    })
  }
  return options
}

export const useDeviceCategory = () => {
  return {
    deviceCategoryList: readonly(deviceCategorySource),
    flatDeviceCategoryList,
    deviceCategoryMap,
    ensureDeviceCategoryList,
    getDeviceCategoryById,
    getDeviceCategoryLabel,
    getDeviceCategoryBreadcrumbLabel,
    getLegacyDeviceFamilyByCategory,
    getLegacyDeviceFamilyByCategoryName,
    getDeviceCategoryIdByNames,
    getDeviceCategoryIdByLegacyFamily,
    getLegacyDeviceCategoryOptions
  }
}
