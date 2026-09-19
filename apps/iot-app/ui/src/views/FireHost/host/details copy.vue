<template>
    <ContentWrap>
        <el-button type="primary" @click="$router.replace('/FireHost/host/index')">
            <Icon class="mr-5px" icon="fa:mail-reply" /> 返回
        </el-button>
    </ContentWrap>
    <ContentWrap>
        <el-descriptions title="" :column="5">
            <el-descriptions-item label="所属产品">
                {{ hostData.productName }}
            </el-descriptions-item>
            <el-descriptions-item label="设备名称">
                {{ hostData.deviceName }}
            </el-descriptions-item>
            <el-descriptions-item label="设备编码">{{ hostData.deviceKey }}</el-descriptions-item>
            <el-descriptions-item label="设备状态">
                <dict-tag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="hostData.state" />
            </el-descriptions-item>
            <el-descriptions-item label="设备类型">
                <dict-tag :type="DICT_TYPE.IOT_DEVICE_TYPE" :value="hostData.deviceFamily" />
            </el-descriptions-item>
            <el-descriptions-item label="心跳保活时间">
                {{ hostData.keepaliveTime }}
            </el-descriptions-item>
            <el-descriptions-item label="激活时间">
                {{ formatTime(hostData.activeTime, 'yyyy-MM-dd HH:mm:ss') }}
            </el-descriptions-item>
            <el-descriptions-item label="上线时间">
                {{ formatTime(hostData.createTime, 'yyyy-MM-dd HH:mm:ss') }}
            </el-descriptions-item>
        </el-descriptions>
    </ContentWrap>
    <el-row :gutter="10">
        <el-col :span="5">
            <ul class="" style="overflow: auto;height: 68vh;">
                <ContentWrap>
                    <div class="camWrap-main">
                        <div class="camWrap-item" v-for="item in hostData.videoUrl" :key="item">
                            <video :src="item" width="100%" height="100%" controls autoplay muted></video>
                        </div>
                    </div>
                </ContentWrap>
            </ul>
        </el-col>
        <el-col :span="4">
            <ContentWrap>
                <aside>
                    <div class="aside-main">
                        <div class="aside-item" v-for="item in hostData.thingModels" :key="item.id">
                            <div style="padding-bottom: 0px;">
                                <!-- <span style="width: 24px;height: 24px;border-radius: 50%;"
                                    :style="{ backgroundColor: item.color }"></span> -->
                                <span style="width: 24px;height: 24px;border-radius: 50%;background-color: #67c23a;"
                                    v-if="item.status == 0"></span>
                                <span style="width: 24px;height: 24px;border-radius: 50%;background-color: crimson;"
                                    v-else-if="item.status == 1"></span>
                                <span style="width: 24px;height: 24px;border-radius: 50%;border: 1px solid #ccc;"
                                    v-else></span>
                            </div>
                            <div><span>{{ item.name }}</span></div>
                        </div>
                    </div>
                    <div class="btn-main">
                        <el-row class="mb-4">
                            <el-button class="btn-item" type="primary" @click="trigger('global_reset')">复位</el-button>
                        </el-row>
                        <el-row class="mb-4">
                            <el-button class="btn-item" type="primary" @click="trigger('global_mute')">消音</el-button>
                        </el-row>

                        <el-row class="mb-4">
                            <el-button class="btn-item" type="success"
                                @click="trigger('global_automatic')">自动允许</el-button>
                        </el-row>
                        <el-row class="mb-4">
                            <el-button class="btn-item" type="success"
                                @click="trigger('global_autodisable')">自动禁止</el-button>
                        </el-row>
                    </div>
                </aside>
            </ContentWrap>
        </el-col>
        <el-col :span="15">
            <ContentWrap>
                <div style="padding-bottom: 10px;" class="flex items-center justify-between">
                    <h4>点位信息</h4>
                    <el-button type="primary" @click="openForm('新增')">新增点位</el-button>
                </div>

                <div class="wrap-main">
                    <el-card class="box-card" shadow="never" v-for="(item, index) in hostData.iotDevicePoints"
                        :key="item.id" @mouseenter="handleMouseEnter(index)" @mouseleave="handleMouseLeave"
                        style="position: relative;">
                        <div class="card-item">
                            <div class="flex items-center justify-between">
                                <span>分区{{ item.pointName }}</span>
                                <span>
                                    <div v-if="item.status == '03'"
                                        style="width: 12px;height: 12px;border-radius: 50%;background-color: #67c23a;">
                                    </div>
                                    <div v-else-if="item.status == '0F'"
                                        style="width: 12px;height: 12px;border-radius: 50%;background-color: red;">
                                    </div>
                                    <div v-else
                                        style="width: 12px;height: 12px;border-radius: 50%;border: #ccc 1px solid;">
                                    </div>
                                    <!-- <div v-if="item.status == 0"
                                        style="width: 12px;height: 12px;border-radius: 50%;background-color: #67c23a;">
                                    </div>
                                    <div v-else-if="item.status == 1"
                                        style="width: 12px;height: 12px;border-radius: 50%;background-color: red;">
                                    </div>
                                    <div v-else
                                        style="width: 12px;height: 12px;border-radius: 50%;border: #ccc 1px solid;">
                                    </div> -->
                                </span>
                            </div>
                            <div><span>{{ item.address }}</span></div>
                            <div>
                                <div :style="{ color: '#67c23a' }" v-if="item.status == 0">
                                    <Icon :size="10" icon="fa:get-pocket" />
                                    {{ '启动' }}
                                </div>
                                <div :style="{ color: 'red' }" v-else-if="item.status == 1">
                                    <Icon :size="10" icon="fa:get-pocket" />
                                    {{ '停止' }}
                                </div>
                                <div :style="{ color: '#ccc' }" v-else>
                                    <Icon :size="10" icon="fa:get-pocket" />
                                    {{ '空' }}
                                </div>
                            </div>
                        </div>
                        <div class="handleModel" :class="{ 'handleModelAct': handleOPEN == index }">
                            <div class="handleModel-mian">
                                <el-row class="mb-4" style="width: 100%;">
                                    <el-button class="modelEvent" plain link type="primary"
                                        @click="openForm('修改', item)">
                                        <Icon class="mr-5px" icon="ep:edit" />
                                        修改
                                    </el-button>
                                    <el-button class="modelEvent" plain link type="primary"
                                        @click="handleDelete(item.id)">
                                        <Icon class="mr-5px" icon="ep:delete" />
                                        删除
                                    </el-button>
                                </el-row>
                                <el-row class="mb-4" style="width: 100%;">
                                    <el-button class="modelEvent" plain link type="primary"
                                        @click="trigger('start', item)">
                                        <Icon class="mr-5px" icon="ep:video-play" />
                                        启动
                                    </el-button>
                                    <el-button class="modelEvent" plain link type="primary"
                                        @click="trigger('stop', item)">
                                        <Icon class="mr-5px" icon="ep:video-pause" />
                                        停止
                                    </el-button>
                                </el-row>
                            </div>
                        </div>
                    </el-card>
                </div>
            </ContentWrap>
        </el-col>
    </el-row>

    <el-dialog v-model="dialogVisible" title="命令下发" width="30%" :before-close="handleClose">
        <el-input v-model="sendCommandForm.password" type="password" show-password placeholder="请输入用户密码" />
        <template #footer>
            <span class="dialog-footer">
                <el-button type="primary" @click="sendIn">
                    确定
                </el-button>
            </span>
        </template>
    </el-dialog>

    <DrawerForm ref="formRef" @success="getHost" :deviceIdProps="hostData.deviceId" />

</template>

<script setup lang='ts'>
import { ref, onMounted, } from 'vue';
import { formatTime } from '@/utils';
import DrawerForm from './drawerFormPoint.vue';
import { DICT_TYPE } from '@/utils/dict';
import { useRoute } from 'vue-router';
import { delHostApi, getHostApi } from '@/api/FireHost/host';
import { getDeviceSendCommand } from '@/api/equipment/equipmentx/deviceData';


const route: any = useRoute();
console.log(route.query?.id);

const message = useMessage() // 消息弹窗

const hostData = ref<any>({});

const getHost = async () => {
    hostData.value = await getHostApi({ id: route.query?.id }) || {}

}



const handleOPEN = ref(-1)
const handleMouseEnter = (index) => {
    handleOPEN.value = index
}

const handleMouseLeave = () => {
    handleOPEN.value = -1
}

// 发送指令-启停
let sendCommandForm = ref({
    deviceId: route.query?.id,
    serviceKey: '',
    password: '',
    pointId: '',
})
const dialogVisible = ref(false)

const handleClose = () => {
    sendCommandForm.value = {
        deviceId: route.query?.id,
        serviceKey: '',
        password: '',
        pointId: '',
    }
    dialogVisible.value = false
}
const trigger = async (type: string, item?: any) => {
    sendCommandForm.value.serviceKey = type
    sendCommandForm.value.pointId = item?.id || ''
    dialogVisible.value = true
}
const sendIn = async () => {
    console.log(sendCommandForm.value);
    const res = await getDeviceSendCommand(sendCommandForm.value)
    console.log(res);
    message.success('操作成功')
    handleClose();
}


/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, row?: any) => {
    formRef.value.open(type, row)
}

/** 删除按钮操作 */
const handleDelete = async (id: number) => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起删除
        await delHostApi(id)
        message.success('删除成功')
        // 刷新列表
        await getHost()
    } catch { }
}

const stopInter = setInterval(() => {
    getHost()
}, 1000)

onMounted(() => {
    getHost()

})

onUnmounted(() => {
    clearInterval(stopInter)
})

</script>

<style scoped lang="scss">
.camWrap-main {
    width: 100%;
    display: grid;
    gap: 10px 15px;
    grid-template-columns: repeat(1, 1fr);
    grid-template-rows: repeat(auto-fill, minmax(200px, 1fr));
    box-sizing: border-box;

    .camWrap-item {
        width: 320px;
        height: 200px;
        padding: 10px;
        background-image: url('@/assets/imgs/echHost/camearBk.png');
        background-size: 100% 100%;
        box-sizing: border-box;

        &:hover {
            background-image: url('@/assets/imgs/echHost/camearActBk.png');
            background-size: 100% 100%;
        }
    }
}

aside {
    width: 100%;
    box-sizing: border-box;

    .aside-main {
        width: 100%;
        padding: 10px 0;
        display: grid;
        gap: 30px 0px;
        grid-template-columns: repeat(3, 1fr);
        box-sizing: border-box;

        .aside-item {
            width: 100%;
            display: flex;
            justify-content: center;
            align-items: center;
            flex-wrap: wrap;
            text-align: center;
            box-sizing: border-box;

            div {
                width: 100%;
                font-size: 14px;

                span {
                    display: inline-block;
                }

            }
        }
    }

    .btn-main {
        width: 100%;
        padding: 10px 15px;
        text-align: center;
        box-sizing: border-box;

        .btn-item {
            width: 100%;
            height: 40px;
        }
    }
}



.wrap-main {
    width: 100%;
    display: grid;
    gap: 10px 15px;
    grid-template-columns: repeat(4, 1fr);
    box-sizing: border-box;
}

.box-card {
    width: 245px;
    box-sizing: border-box;

    .card-item {
        width: 100%;
        padding: 15px;
        height: 130px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        box-sizing: border-box;
        font-size: 14px;
        font-weight: 400;

        div:nth-child(1) {
            color: #9CA3AF;
        }

        div:nth-child(2) {
            color: #000000;
        }
    }

    .handleModel {
        display: none;
    }

    .handleModelAct {
        display: block;
        width: 100%;
        height: 100%;
        background-color: rgba(0, 0, 0, 0.75);
        position: absolute;
        top: 0;
        left: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;

        .modelEvent {
            color: #ffffff;

            &:hover {
                color: #adadad;
            }
        }
    }
}

::v-deep(.el-card__body) {
    padding: 0px;
}
</style>