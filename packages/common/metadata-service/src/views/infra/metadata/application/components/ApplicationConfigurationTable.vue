<script setup lang="ts">
import type { StudioApplicationConfigEntry } from '../../../../../api/metadataTypes'

const model = defineModel<StudioApplicationConfigEntry[]>({ required: true })
function add() {
  model.value = [
    ...(model.value ?? []),
    {
      path: '',
      profile: 'COMMON',
      source: 'ENVIRONMENT',
      value: '',
      sensitive: false
    }
  ]
}
function update(index: number, patch: Partial<StudioApplicationConfigEntry>) {
  model.value = model.value.map((entry, current) => current === index ? { ...entry, ...patch } : entry)
}
function remove(index: number) {
  model.value = model.value.filter((_, current) => current !== index)
}
</script>

<template>
        <el-button class="mb-10px" text type="primary" @click="add">
          <Icon class="mr-5px" icon="ep:plus" />新增配置项
        </el-button>
        <el-table :data="model" border size="small">
          <el-table-column label="配置路径" min-width="210">
            <template #default="{ row, $index }">
              <el-input :model-value="row.path" @update:model-value="update($index, { path: $event })" placeholder="app.database.jdbcUrl" />
            </template>
          </el-table-column>
          <el-table-column label="环境" width="140">
            <template #default="{ row, $index }">
              <el-select :model-value="row.profile" @update:model-value="update($index, { profile: $event })">
                <el-option label="通用" value="COMMON" />
                <el-option label="开发" value="DEVELOPMENT" />
                <el-option label="生产" value="PRODUCTION" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="来源" width="140">
            <template #default="{ row, $index }">
              <el-select :model-value="row.source" @update:model-value="update($index, { source: $event })">
                <el-option label="环境变量" value="ENVIRONMENT" />
                <el-option label="字面量" value="LITERAL" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="值" min-width="170">
            <template #default="{ row, $index }">
              <el-input :model-value="row.value" @update:model-value="update($index, { value: $event })" :disabled="row.source === 'ENVIRONMENT'" />
            </template>
          </el-table-column>
          <el-table-column label="敏感" width="80" align="center">
            <template #default="{ row, $index }">
              <el-switch :model-value="row.sensitive" @update:model-value="update($index, { sensitive: $event })" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ $index }">
              <el-button link type="danger" @click="remove($index)">
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
</template>
