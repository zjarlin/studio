import type { ContributedSetting, Setting, Settings, SettingsRegistry } from './settings'

export function createSettingsRegistry(source: readonly Settings[]): SettingsRegistry {
  const contributions = [...source].sort((left, right) =>
    (left.order ?? 0) - (right.order ?? 0) || left.key.localeCompare(right.key),
  )
  const keys = contributions.map((contribution) => contribution.key)
  if (new Set(keys).size !== keys.length) {
    throw new Error('设置贡献标识不能重复')
  }

  return {
    load: async () => {
      const groups = await Promise.all(contributions.map(async (contribution) =>
        (await contribution.load()).map((setting) => ({
          ...setting,
          source: contribution.key,
          sourceName: contribution.name,
        })),
      ))
      return groups.flat()
    },
    save: async (settings) => {
      const grouped = new Map<string, ContributedSetting[]>()
      settings.forEach((setting) => {
        const rows = grouped.get(setting.source) ?? []
        rows.push(setting)
        grouped.set(setting.source, rows)
      })
      await Promise.all(contributions.map((contribution) => {
        const rows = grouped.get(contribution.key)
        return rows?.length ? contribution.save(rows.map(withoutSource)) : Promise.resolve()
      }))
    },
  }
}

function withoutSource({ source: _, sourceName: __, ...setting }: ContributedSetting): Setting {
  return setting
}
