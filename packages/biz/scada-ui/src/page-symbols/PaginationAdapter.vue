<script setup lang="ts">
import { ref } from 'vue'
import Pagination from '../../../../common/ui-kit/src/components/Pagination/index.vue'
import 'element-plus/theme-chalk/el-pagination.css'
import 'element-plus/theme-chalk/el-select.css'
import 'element-plus/theme-chalk/el-input.css'

// 总数由图元参数或宿主数据输入，适配器只保存此实例的页码与分页事件。
withDefaults(defineProps<{ total?: number }>(), { total: 0 })
const page = ref(1)
const limit = ref(20)
const lastRequest = ref({ page: 1, limit: 20 })
</script>
<template>
  <section class="pagination-adapter">
    <Pagination v-model:page="page" v-model:limit="limit" :total="total" @pagination="lastRequest = $event" />
    <output aria-label="分页请求">{{ lastRequest.page }} / {{ lastRequest.limit }}</output>
  </section>
</template>
<style scoped>
.pagination-adapter { padding: 20px; background: #ffffff; color: #18324f; height: 100%; box-sizing: border-box; }
output { display: block; margin-top: 20px; }
</style>
