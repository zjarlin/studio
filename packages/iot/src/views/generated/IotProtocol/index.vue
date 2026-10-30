<template>
  <ContentWrap>
    <MetadataQueryBar
      v-model="query"
      :fields="queryFields"
      :loading="loading"
      :search-label="t('common.query')"
      :reset-label="t('common.reset')"
      @search="search"
      @reset="reset"
    />
  </ContentWrap>
  <ContentWrap>
    <MetadataTable v-loading="loading" :columns="columns" :rows="rows">
      <el-table-column align="center" fixed="right" :label="t('table.action')" width="100">
        <template #default="scope">
          <el-button link type="primary" @click="detailRef?.open(scope.row.id)">{{
            t('action.detail')
          }}</el-button>
        </template>
      </el-table-column>
    </MetadataTable>
    <Pagination
      v-model:limit="pageSize"
      v-model:page="pageNo"
      :total="total"
      @pagination="load()"
    />
  </ContentWrap>
  <IotProtocolDetail ref="detailRef" />
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { MetadataQueryBar, MetadataTable, useMetadataPage, type PageMetadata } from '@metadata-ui'
import request from '@/config/axios'
import { getDictOptions, loadDictOptions } from '@/utils/dict'
import { useI18n } from '@/hooks/web/useI18n'
import * as api from './IotProtocolApi'
import IotProtocolDetail from './IotProtocolDetail.vue'

defineOptions({ name: 'IotProtocol' })
const { t } = useI18n()
const detailRef = ref<InstanceType<typeof IotProtocolDetail>>()
const { query, queryFields, columns, rows, total, pageNo, pageSize, loading, load, search, reset } =
  useMetadataPage({
    metadata: () => request.get<PageMetadata>({ url: '/iot/protocol/metadata' }),
    page: api.getIotProtocolPage,
    options: (property) =>
      property.dictionaryCode
        ? getDictOptions(property.dictionaryCode).map((option) => ({
            label: option.label,
            value:
              property.type === 'integer' || property.type === 'number'
                ? Number(option.value)
                : property.type === 'boolean'
                  ? String(option.value) === 'true'
                  : String(option.value)
          }))
        : undefined
  })
onMounted(async () => {
  await loadDictOptions()
  await load()
})
</script>
