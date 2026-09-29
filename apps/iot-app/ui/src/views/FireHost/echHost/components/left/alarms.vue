<template>
    <div class='alarms'>
        <el-table :data="tableData"  style="width: 100%" max-height="220">
            <el-table-column prop="alarmTimeStr" label="告警时间" show-overflow-tooltip />
            <el-table-column prop="alarmType" label="告警类型" />
            <el-table-column prop="tenantName" label="单位名称" />
            <el-table-column prop="alarmContent" label="告警描述" show-overflow-tooltip />
        </el-table>
    </div>
</template>

<script setup lang='ts'>
import { ref, onMounted, } from 'vue';
import { getAlarmPageApi } from '@/api/FireHost/echHost';

import bar from '@/assets/imgs/echHost/header/box-back.png';

const bg = {
  backgroundImage: 'url(' + bar + ')',
  borderColor: '#95dded',
}

const loading = ref(false);
const params = reactive({
    pageNo: 1,
    pageSize: 10,
});

const tableData = ref([])


const getAlarmPage = async () => {
    loading.value = true
    try {
        const res = await getAlarmPageApi(params)

        tableData.value = res.list

    } finally {
        loading.value = false
    }
}

onMounted(() => {
    getAlarmPage()

})

</script>

<style scoped>
.alarms {
    width: 100%;
    box-sizing: border-box;
}

::v-deep(.el-table th) {
    background: url('@/assets/imgs/echHost/header/back-center.png') no-repeat;
    background-size: 100% 100%;
}

::v-deep(.el-table th):nth-child(1) {
    background: url('@/assets/imgs/echHost/header/back-l.png') no-repeat;
    background-size: 100% 100%;
}

::v-deep(.el-table th):nth-last-child(1) {
    background-image: url('@/assets/imgs/echHost/header/box-back.png') !important;
    background-size: 100% 100%;
}
</style>
