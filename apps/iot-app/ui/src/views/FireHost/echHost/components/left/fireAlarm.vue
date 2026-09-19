<template>
    <div class='fireAlarm'>
        <el-table ref="scrollTopref" :data="tableData" style="width: 100%" max-height="220px">
            <el-table-column prop="alarmTimeStr" label="告警时间" show-overflow-tooltip />
            <el-table-column prop="tenantName" label="单位名称" />
            <el-table-column prop="alarmContent" label="告警描述" show-overflow-tooltip />
        </el-table>
    </div>
</template>

<script setup lang='ts'>
import { ref, onMounted, } from 'vue';
import { getFireAlarmPageApi } from '@/api/FireHost/echHost';


const loading = ref(false);
const maxPage = ref(0)
const params = reactive({
    pageNo: 1,
    pageSize: 10,
});

const tableData = ref([])

const getFireAlarmPage = async () => {
    loading.value = true
    try {
        const res = await getFireAlarmPageApi(params)

        tableData.value = res.list
        // 计算最大分页数
        maxPage.value = Math.ceil(res.total / params.pageSize)

    } finally {
        loading.value = false
    }
}


onMounted(() => {
    getFireAlarmPage()


})

</script>

<style scoped>
.fireAlarm {
    width: 100%;
    box-sizing: border-box;
}

/* ::v-deep(.el-table th) {
    background-color: rgba(0, 108, 249, 0.3) !important;
} */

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
