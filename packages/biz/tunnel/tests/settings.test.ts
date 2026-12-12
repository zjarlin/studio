import { expect, test } from 'bun:test'
import { TunnelEnvironmentSchema } from '../backend/environment.ts'
import { TUNNEL_SETTING_FIELDS } from '../shared/settings.ts'

test('设置页的配置键和必填标记与后端 schema 一致', () => {
  const fields = Object.fromEntries(TUNNEL_SETTING_FIELDS.map(({ key, required }) => [key, required]))
  const schema = Object.entries(TunnelEnvironmentSchema.shape)
  expect(TUNNEL_SETTING_FIELDS).toHaveLength(schema.length)
  expect(fields).toEqual(Object.fromEntries(schema.map(([key, value]) => [key, !value.safeParse(undefined).success])))
})
