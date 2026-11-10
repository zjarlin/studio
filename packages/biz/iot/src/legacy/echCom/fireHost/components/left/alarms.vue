<template>
    <div class='alarms'>
        <el-table :data="tableData" style="width: 100%" max-height="220">
            <el-table-column prop="alarmTimeStr" label="告警时间" show-overflow-tooltip />
            <el-table-column prop="alarmType" label="告警类型" />
            <el-table-column prop="tenantName" label="单位名称" />
            <el-table-column prop="alarmContent" label="告警描述" show-overflow-tooltip />
        </el-table>
    </div>
</template>

<script setup lang='ts'>
import { ref, onMounted, } from 'vue';
import { getAlarmPageApi } from '@iot/api/FireHost/echHost';

import bar from '@iot/assets/imgs/echHost/header/box-back.png';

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
        console.log('114514', res)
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
</style>
