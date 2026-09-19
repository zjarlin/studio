<template>
    <div class='index'>
        <header>
            <el-row :gutter="20">
                <el-col :span="6">
                    <div class="grid-content grid-left">
                        <span>{{ dayjs(new Date()).format('YYYY-MM-DD') }}</span>
                        <span>{{ dateTimes }}</span>
                        <span>{{ dateYear() }}</span>
                        <span>|</span>
                        <span>
                            <img class="m--5px" src="@/assets/imgs/echHost/header/sounl.png" width="30" height="20"
                                alt="" />
                            <!-- <el-button type="info" size="small" circle link>
                                <Icon class="mr-0px" icon="fa-solid:cloud" />
                            </el-button> -->
                        </span>
                    </div>
                </el-col>
                <el-col :span="12">
                    <div class="grid-content"></div>
                </el-col>
                <el-col :span="6">
                    <div class="grid-content grid-right">
                        <div>
                            <span v-if="!$route.fullPath.includes('Com')"
                                style="font-size: 20px;color: #8EC2FF;cursor: pointer;"
                                @click="$router.replace('/')">消防大屏</span>
                        </div>
                        <div class="button-row">
                            <img src="@/assets/imgs/echHost/header/img1.png" width="32" height="32" alt="" />
                            <img src="@/assets/imgs/echHost/header/img2.png" width="32" height="32" alt="" />
                            <img src="@/assets/imgs/echHost/header/img3.png" width="32" height="32" alt="" />
                            <img src="@/assets/imgs/echHost/header/user.png" width="32" height="32" alt="" />
                            <!-- <el-button type="info" :icon="Search" size="small" circle />
                            <el-button type="info" size="small" circle>
                                <Icon class="mr-0px" icon="fa:bell-o" />
                            </el-button>
                            <el-button type="info" size="small" circle>
                                <Icon class="mr-0px" icon="ep:setting" />
                            </el-button>
                            <el-button type="info" size="small" circle>
                                <Icon class="mr-0px" icon="ep:avatar" />
                            </el-button> -->
                        </div>
                    </div>
                </el-col>
            </el-row>
        </header>
        <main>
            <div class="main-title">主机操作</div>
            <div class="main-content">
                <el-row :gutter="20" style="margin-right: -70px;">
                    <el-col :span="5.5">
                        <ul class="" style="overflow: auto;height: 100%;">
                            <ContentWrap style="background-color: #223388;border: none;">
                                <div class="camWrap-main">
                                    <!-- <div class="camWrap-item" v-for="item in hostData.videoUrl" :key="item">
                                        <video :src="item" width="100%" height="100%" controls autoplay muted></video>
                                    </div> -->
                                    <!-- 默认数据 -->
                                    <div class="camWrap-item" v-for="item in videoUrl" :key="item">
                                        <video :src="item" width="100%" height="100%" controls autoplay muted></video>
                                    </div>
                                </div>
                            </ContentWrap>
                        </ul>
                    </el-col>
                    <el-col :span="4.5">
                        <aside
                            style="background-color: #223388;padding: 10px 20px;height:calc(100% - 15px);box-sizing: border-box;">
                            <div class="aside-title">
                                <p>主机状态</p>
                            </div>
                            <div class="aside-main">
                                <!-- <div class="aside-item" v-for="item in hostData.thingModels" :key="item.id"> -->
                                <!-- 默认数据 -->
                                <div class="aside-item" v-for="item in thingModels" :key="item.id">
                                    <div style="padding-bottom: 0px;">
                                        <!-- <span style="width: 24px;height: 24px;border-radius: 50%;"
                                    :style="{ backgroundColor: item.color }"></span> -->
                                        <span
                                            style="width: 24px;height: 24px;border-radius: 50%;background-color: #67c23a;"
                                            v-if="item.status == '1'"></span>
                                        <span
                                            style="width: 24px;height: 24px;border-radius: 50%;background-color: crimson;"
                                            v-else-if="item.status == '0'"></span>
                                        <span
                                            style="width: 24px;height: 24px;border-radius: 50%;border: 1px solid #ccc;"
                                            v-else></span>
                                    </div>
                                    <div><span>{{ item.name }}</span></div>
                                </div>
                            </div>
                            <div class="btn-main">
                                <el-row class="mb-4">
                                    <el-button class="btn-item" type="primary"
                                        @click="trigger('global_reset')">复位</el-button>
                                </el-row>
                                <el-row class="mb-4">
                                    <el-button class="btn-item" type="primary"
                                        @click="trigger('global_mute')">消音</el-button>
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
                    </el-col>
                    <el-col :span="14">
                        <ContentWrap style="background-color: #2546AC;border: none;">
                            <div style="padding-bottom: 10px;color: #fff;" class="flex items-center justify-between">
                                <p>点位信息</p>
                            </div>
                        </ContentWrap>
                        <ContentWrap style="background-color: #2546AC;border: none;">

                            <div class="wrap-main">
                                <!-- <el-card class="box-card" shadow="never"
                                    v-for="(item, index) in hostData.iotDevicePoints" :key="item.id"
                                    @mouseenter="handleMouseEnter(index)" @mouseleave="handleMouseLeave"
                                    style="position: relative;"> -->
                                <!-- 默认数据 -->
                                <el-card class="box-card" shadow="never" v-for="(item, index) in iotDevicePoints"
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
                                            <div :style="{ color: '#67c23a' }" v-if="item.status == '03'">
                                                <Icon :size="10" icon="fa:get-pocket" />
                                                {{ '启动' }}
                                            </div>
                                            <div :style="{ color: 'red' }" v-else-if="item.status == '0F'">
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
            </div>
        </main>
    </div>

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
import DrawerForm from '../../host/drawerFormPoint.vue';
import { DICT_TYPE } from '@/utils/dict';
import { delHostApi, getHostInfoApi } from '@/api/FireHost/host';
import { getDeviceSendCommand } from '@/api/equipment/equipmentx/deviceData';
import dayjs from 'dayjs';



const route: any = useRoute();
console.log(route.query?.id);

const message = useMessage() // 消息弹窗

const hostData = ref<any>({});

const getHost = async () => {
    hostData.value = await getHostInfoApi(route.query?.id) || {}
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

const dateYear = () => {
    const now = new Date()
    const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
    return `${week[now.getDay()]} `
    // `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${now.getHours()}:${now.getMinutes()}:${now.getSeconds()}`
}
const dateTimes = ref('00:00:00')
const dateTime = () => {
    const now = new Date()
    dateTimes.value = `${now.getHours()}:${now.getMinutes()}:${now.getSeconds()}`
}

const stopTime = setInterval(() => {
    dateTime()
}, 1000);



// 配置默认数据
const videoUrl = ref([
    "http://61.163.60.12:50090//lane/20250414173010005.live.mp4",
    "http://61.163.60.12:50090//rtp/31011500991320050584_31011500991320050585.live.mp4",
    "http://61.163.60.12:50090//rtp/34020000001110000112_34020000001320000002.live.mp4"
])

const thingModels = ref(
    [
        {
            "createTime": 1757294603000,
            "updateTime": 1764753890000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 450,
            "identifier": "main_power",
            "name": "主电工作",
            "description": "0：故障，1：正常",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "1"
        },
        {
            "createTime": 1757294711000,
            "updateTime": 1764753884000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 451,
            "identifier": "backup_power",
            "name": "备电工作",
            "description": "0：故障，1：正常",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "1"
        },
        {
            "createTime": 1757294809000,
            "updateTime": 1757294809000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 452,
            "identifier": "mute",
            "name": "消音",
            "description": "0：关闭，1：开启",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "0"
        },
        {
            "createTime": 1757294897000,
            "updateTime": 1757294914000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 453,
            "identifier": "self_check",
            "name": "自检",
            "description": "0：关闭，1：开启",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "0"
        },
        {
            "createTime": 1757294965000,
            "updateTime": 1773715792000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 454,
            "identifier": "fire",
            "name": "火警",
            "description": "0：关闭，1：开启",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "0"
        },
        {
            "createTime": 1757295255000,
            "updateTime": 1757295255000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 455,
            "identifier": "fault",
            "name": "故障",
            "description": "0：正常，1：故障",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "0"
        },
        {
            "createTime": 1757295300000,
            "updateTime": 1757295300000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 456,
            "identifier": "system_fault",
            "name": "系统故障",
            "description": "0：正常，1：故障",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "0"
        },
        {
            "createTime": 1757295387000,
            "updateTime": 1757295400000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 457,
            "identifier": "spray",
            "name": "喷洒允许",
            "description": "0：禁止，1：允许",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "0"
        },
        {
            "createTime": 1757295772000,
            "updateTime": 1757295772000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 458,
            "identifier": "delay",
            "name": "延时",
            "description": "0：关闭，1：开启",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "0"
        },
        {
            "createTime": 1757295772000,
            "updateTime": 1757295772000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 470,
            "identifier": "auto_allow",
            "name": "自动允许",
            "description": "0：关闭，1：开启",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "1"
        },
        {
            "createTime": 1757295772000,
            "updateTime": 1757295772000,
            "creator": "1",
            "updater": "1",
            "deleted": false,
            "id": 471,
            "identifier": "manual_allow",
            "name": "手动允许",
            "description": "0：关闭，1：开启",
            "productId": 19,
            "type": 1,
            "property": "",
            "event": "",
            "service": "",
            "propertyType": "int",
            "propertyUnit": "",
            "status": "1"
        }
    ]
)

const iotDevicePoints = ref(
    [
        {
            "createTime": 1754643123000,
            "updateTime": 1765615324000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 1,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-001",
            "pointType": "03",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "1",
            "address": "点型感烟",
            "status": "0F"
        },
        {
            "createTime": 1754643154000,
            "updateTime": 1770090122000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 2,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-002",
            "pointType": "02",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "2",
            "address": "点型感温",
            "status": "0F"
        },
        {
            "createTime": 1754643298000,
            "updateTime": 1772760173000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 3,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-003",
            "pointType": "11",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "3",
            "address": "手动按钮",
            "status": "0F"
        },
        {
            "createTime": 1754643409000,
            "updateTime": 1772760208000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 4,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-004",
            "pointType": "76",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "4",
            "address": "声光警报",
            "status": "15"
        },
        {
            "createTime": 1754643638000,
            "updateTime": 1770090084000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 5,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-050",
            "pointType": "19",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "50",
            "address": "排烟机",
            "status": "0F"
        },
        {
            "createTime": 1754643679000,
            "updateTime": 1772760269000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 6,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-051",
            "pointType": "20",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "51",
            "address": "送风机",
            "status": "0F"
        },
        {
            "createTime": 1754643735000,
            "updateTime": 1765613804000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 7,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-052",
            "pointType": "21",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "52",
            "address": "新风机",
            "status": "0F"
        },
        {
            "createTime": 1754643763000,
            "updateTime": 1765613824000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 8,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-053",
            "pointType": "16",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "53",
            "address": "消火栓泵",
            "status": "0F"
        },
        {
            "createTime": 1754643794000,
            "updateTime": 1770090178000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 9,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-054",
            "pointType": "17",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "54",
            "address": "喷淋泵",
            "status": "0F"
        },
        {
            "createTime": 1754643834000,
            "updateTime": 1765613878000,
            "creator": "",
            "updater": null,
            "deleted": false,
            "id": 10,
            "deviceId": 46,
            "pointName": null,
            "pointKey": "001001-055",
            "pointType": "18",
            "hostNo": "1",
            "circuitNo": "1",
            "addressNo": "55",
            "address": "稳压泵",
            "status": "0F"
        }
    ]
)


onMounted(() => {
    getHost()


})


onUnmounted(() => {
    clearInterval(stopTime)
})

</script>

<style scoped lang="scss">
.index {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 999;
    color: #fff;
    background-color: #000;
    width: 100vw;
    height: 100vh;
    box-sizing: border-box;
}


header {
    width: 100%;
    height: 90px;
    line-height: 90px;
    padding: 0 60px;
    background: url('@/assets/imgs/echHost/bt.png') 100% 100%;
    box-sizing: border-box;

    .grid-content {
        height: 100%;
        box-sizing: border-box;
    }

    .grid-left {
        span {
            padding: 0 10px;
        }
    }

    .grid-right {
        display: flex;
        justify-content: space-between;
        align-items: center;

        span {
            padding: 0 10px;
        }

        .button-row {
            display: flex;
            flex-wrap: wrap;
            gap: 0.8rem;
            align-items: center;
        }
    }
}


main {
    margin-top: 20px;
    width: 100%;
    height: calc(100vh - 90px);

    box-sizing: border-box;
    background-image: url('@/assets/imgs/echHost/mapIcon/hostBK.png');
    background-size: 100% 100%;
    box-sizing: border-box;

    .main-title {
        width: 100%;
        height: 45px;
        line-height: 45px;
        font-weight: 800;
        text-align: center;
        padding-right: 20px;
        box-sizing: border-box;
    }

    .main-content {
        padding: 20px;
        box-sizing: border-box;
    }
}
</style>


<style scoped lang="scss">
.camWrap-main {
    width: 100%;
    display: grid;
    gap: 15px 15px;
    grid-template-columns: repeat(1, 1fr);
    grid-template-rows: repeat(auto-fill, minmax(200px, 1fr));
    box-sizing: border-box;

    .camWrap-item {
        width: 420px;
        height: 230px;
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

    .aside-title {
        padding-bottom: 15px;
        color: #ffffff;
    }

    .aside-main {
        min-width: 240px;
        background: #2546AC;
        color: #ffffff;
        width: 100%;
        padding: 20px 0;
        display: grid;
        gap: 45px 0px;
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
        padding: 10px 0px;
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
    width: 260px;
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
            color: #ffffff85;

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
    background-color: #2546AC;
}

::v-deep(.el-card) {
    border: 1px solid #4572FF;

}
</style>