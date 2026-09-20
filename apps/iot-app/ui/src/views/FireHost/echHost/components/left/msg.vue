<template>
    <div class='msg'>
        <div class="tabs-box">
            <div class="tabs" v-for="(item, index) in reminderList" :key="index"
                :class="msgIndex == index ? 'tabsAct' : ''" @click="tabMsg(index)">
                <span>{{ item }}</span>
            </div>
        </div>
        <div class="table-box">
            <el-table :data="tableData" style="width: 100%" max-height="200">
                <el-table-column prop="createTime" label="创建时间" width="180" >
                    <template #default="scope">
                        {{ formatTime(scope.row.createTime, 'yyyy-MM-dd HH:mm:ss') }}
                    </template>
                </el-table-column>
                <el-table-column prop="templateType" label="通知类型">
                    <template #default="scope">
                        <!-- <dict-tag :type="DICT_TYPE.IOT_ALARM_NOTICE_TYPE" :value="scope.row.templateType" /> -->
                        <span v-if="scope.row.templateType === 1">邮件</span>
                        <span v-if="scope.row.templateType === 2">短信</span>
                    </template>
                </el-table-column>
                <el-table-column prop="templateContent" label="标题内容" show-overflow-tooltip />
            </el-table>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { formatTime } from '@/utils'
import { ref, onMounted, } from 'vue';
import { DICT_TYPE } from '@/utils/dict';
import { getMessageApi } from '@/api/FireHost/echHost';


const msgIndex = ref(0)
const reminderList = [
    '邮件',
    '短信',
]

const tabMsg = (index) => {
    console.log(index);
    msgIndex.value = index
    params.templateId = index + 1
    getMessage()
}


const loading = ref(false);
const params = reactive({
    pageNo: 1,
    pageSize: 10,
    templateId: msgIndex.value + 1
});

const tableData = ref([])

const getMessage = async () => {
    loading.value = true
    try {
        const res = await getMessageApi(params)

        tableData.value = res

    } finally {
        loading.value = false
    }
}

onMounted(() => {
    tabMsg(msgIndex.value)

})

</script>

<style scoped lang="scss">
.msg {
    width: 100%;
    box-sizing: border-box;
}

.tabs-box {
    width: 100%;
    padding: 0px 20px;
    margin-top: 10px;
    height: 40px;
    line-height: 40px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    box-sizing: border-box;

    .tabs {
        cursor: pointer;
        width: 200px;
        height: 100%;
        text-align: center;
        background: url('@/assets/imgs/echHost/tab.png') 100% 100%;
    }

    .tabsAct {
        color: #1DCEFF;
        background: url('@/assets/imgs/echHost/tabAct.png') 100% 100%;
    }
}

.table-box {
    padding: 10px 15px;
    box-sizing: border-box;

    // ::v-deep(.el-tag, .el-tag.el-tag--primary) {
    //     --el-tag-bg-color: none;
    //     --el-tag-border-color: none;
    // }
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
