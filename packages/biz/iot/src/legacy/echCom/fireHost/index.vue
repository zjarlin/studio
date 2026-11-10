<template>
    <div class="echHost" :class="open == true ? 'indexOpen' : ''">
        <header>
            <el-row :gutter="20">
                <el-col :span="6">
                    <div class="grid-content grid-left">
                        <span>{{ dayjs(new Date()).format('YYYY-MM-DD') }}</span>
                        <span>{{ dateTimes }}</span>
                        <span>{{ dateYear() }}</span>
                        <!-- dayjs().day() -->
                        <span>|</span>
                        <span>
                            <img class="m--5px" src="@iot/assets/imgs/echHost/header/sounl.png" width="30" height="20"
                                alt="" />
                        </span>
                    </div>
                </el-col>
                <el-col :span="12">
                    <div class="grid-content"></div>
                </el-col>
                <el-col :span="6">
                    <div class="grid-content grid-right">
                        <div>
                            <span v-if="!$route.fullPath.includes('Com')" @click="fullScreen">后台管理</span>
                        </div>
                        <div class="button-row">
                            <img src="@iot/assets/imgs/echHost/header/img1.png" width="32" height="32" alt="" />
                            <img src="@iot/assets/imgs/echHost/header/img2.png" width="32" height="32" alt="" />
                            <img src="@iot/assets/imgs/echHost/header/img3.png" width="32" height="32" alt="" />
                            <img src="@iot/assets/imgs/echHost/header/user.png" width="32" height="32" alt="" />
                        </div>
                    </div>
                </el-col>
            </el-row>
        </header>
        <main>
            <ul class="" style="overflow: auto;height: calc(100vh - 90px);">
                <div class="layout">
                    <el-row :gutter="20">
                        <el-col :span="6">
                            <div class="layout-left">
                                <aside>
                                    <div class="title">
                                        <span>火警</span>
                                    </div>
                                    <div class="table-box">
                                        <fireAlarm></fireAlarm>
                                    </div>
                                </aside>
                                <aside>
                                    <div class="title">
                                        <span>告警</span>
                                    </div>
                                    <div class="table-box">
                                        <alarms></alarms>
                                    </div>
                                </aside>
                                <aside class="asideTabBk">
                                    <div class="title">
                                        <span>提醒</span>
                                    </div>
                                    <msg></msg>
                                </aside>
                            </div>
                        </el-col>
                        <el-col :span="12">
                            <div class="layout-center">
                                <div class="mapBox">
                                    <div class="switchBox">
                                        <el-switch v-model="switchValue" active-color="#13ce66" inactive-color="#ff4949"
                                            size="large" ss="ml-2" width="60" inline-prompt active-text="视频"
                                            inactive-text="地图" />
                                    </div>
                                    <div class="mapRef" ref="mapRef" v-show="!switchValue">
                                        <article class="article">
                                            <div class="ws-Alarm" :class="alarmOpen === true ? 'ws-AlarmAct' : ''"
                                                @click="scoketAlarmOpen">
                                                <img src="@iot/assets/imgs/echHost/mapIcon/ws-Alarm.png" width="100%"
                                                    height="100%" alt="">
                                            </div>
                                            <div class="changeBox-host">
                                                <div class="changeBoxHost-group Animashow" v-show="HostVisible">
                                                    <el-checkbox-group v-model="hostCheckList"
                                                        v-if="!$route.fullPath.includes('Com')"
                                                        @change="$router.push({ path: '/Home/echCom/fireHost/components/echHostIndex', query: { id: hostCheckList[hostCheckList.length - 1] } })">
                                                        <el-checkbox v-for="item in hostList" :key="item.id"
                                                            :label="item.deviceName" :value="item.id" />
                                                        <el-checkbox style="display: none;" />
                                                    </el-checkbox-group>
                                                    <el-checkbox-group v-model="hostCheckList" v-else
                                                        @change="$router.push({ path: '/Home/echCom/fireHost/components/echHostIndex', query: { id: hostCheckList[hostCheckList.length - 1], Com: 'EchFire' } })">
                                                        <el-checkbox v-for="item in hostList" :key="item.id"
                                                            :label="item.deviceName" :value="item.id" />
                                                        <el-checkbox style="display: none;" />
                                                    </el-checkbox-group>
                                                </div>
                                                <div class="changeBoxHost-img" @click="HostVisible = !HostVisible">
                                                    <img src="@iot/assets/imgs/echHost/mapIcon/changeBox-host.png"
                                                        width="100%" height="100%" alt="">
                                                </div>
                                            </div>
                                        </article>
                                    </div>
                                    <div class="videoBox" v-show="switchValue && !videoLoad">
                                        <video id="videoPlayer" autoplay></video>
                                    </div>
                                    <div class="videoLoading" v-show="switchValue && videoLoad">
                                        <div>加载中...</div>
                                    </div>
                                </div>
                                <div class="changeBox-map">
                                    <div class="title">
                                        <span>类型</span>
                                    </div>
                                    <div class="changeBox">
                                        <div class="changeBox-item">
                                            <div class="changeBox-group">
                                                <el-checkbox-group v-model="statusCheckList" @change="changeStatus">
                                                    <el-checkbox label="预警" value="预警" />
                                                    <el-checkbox label="告警" value="告警" />
                                                    <el-checkbox label="故障" value="故障" />
                                                </el-checkbox-group>
                                            </div>
                                            <div class="imgs">
                                                <img src="@iot/assets/imgs/echHost/changeBox-status.png" width="100%"
                                                    height="100%" alt="">
                                            </div>
                                        </div>
                                        <div class="changeBox-item">
                                            <div class="changeBox-group">
                                                <ul class="" style="overflow: auto;height: 110px;">
                                                    <el-checkbox-group v-model="typeCheckList" @change="changeType">
                                                        <el-checkbox label="可燃气体探测器" value="combustible" />
                                                        <el-checkbox label="烟感报警器" value="smokeDetector" />
                                                        <el-checkbox label="声光报警器" value="soundAlarm" />
                                                        <el-checkbox label="手动报警器" value="manualAlarm" />
                                                        <el-checkbox label="烟火摄像头" value="smokeVideo" />
                                                    </el-checkbox-group>
                                                </ul>
                                            </div>
                                            <div class="imgs">
                                                <img src="@iot/assets/imgs/echHost/changeBox-type.png" width="100%"
                                                    height="100%" alt="">
                                            </div>
                                        </div>
                                        <div class="changeBox-item">
                                            <div class="changeBox-group">
                                                <ul class="" style="overflow: auto;height: 110px;">
                                                    <el-checkbox-group v-model="nameCheckList" @change="changeName">
                                                        <el-checkbox v-for="item in nameList" :key="item.id"
                                                            :label="item.deviceName" :value="item.deviceName" />
                                                    </el-checkbox-group>
                                                </ul>
                                            </div>
                                            <div class="imgs">
                                                <img src="@iot/assets/imgs/echHost/changeBox-name.png" width="100%"
                                                    height="100%" alt="">
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </el-col>
                        <el-col :span="6">
                            <div class="layout-right">
                                <aside>
                                    <div class="title">
                                        <span>物联</span>
                                    </div>
                                    <div class="ech-box">
                                        <echIot></echIot>
                                    </div>
                                </aside>
                                <aside>
                                    <div class="title">
                                        <span>告警趋势</span>
                                    </div>
                                    <div class="ech-box">
                                        <echTrend></echTrend>
                                    </div>
                                </aside>
                                <aside class="asideTabBk">
                                    <div class="title">
                                        <span>单位统计</span>
                                    </div>
                                    <div class="ech-box">
                                        <echMeter></echMeter>
                                    </div>
                                </aside>
                            </div>
                        </el-col>
                    </el-row>
                </div>
            </ul>
        </main>
    </div>
    <!-- 古娜拉黑暗之神 哇古塔啦 时空穿梭 -->
    <Teleport to="body">
        <div v-if="alarmOpen" class="alarm-modal">
            <div class="modal-content">
                <div class="model-head">
                    <div class="model-nbsp"></div>
                    <div class="model-tit">
                        <span>实时告警信息</span>
                    </div>
                    <div class="model-close">
                        <div class="model-close-btn">
                            <el-button style="color: #fff" plane link :icon="Close"
                                @click="alarmOpen = false"></el-button>
                        </div>
                    </div>
                </div>
                <div class="model-body">
                    <el-table :data="tableData" style="width: 100%" max-height="230" class="tableRowClassName">
                        <el-table-column prop="alarmTimeStr" label="告警时间" align="center" width="180" />
                        <el-table-column prop="alarmType" label="告警类型" align="center" />
                        <el-table-column prop="tenantName" label="单位名称" align="center" />
                        <el-table-column prop="alarmContent" label="告警描述" align="center" show-overflow-tooltip />
                    </el-table>
                </div>
                <div class="model-foot flex items-center justify-between">
                    <div>
                        <span>共{{ total }}条</span>
                    </div>
                    <!-- 分页 -->
                    <div class="page-box">
                        <!-- 羊肉串懒大帝以许-可撤 -->
                        <span style="display: none;"></span>
                    </div>
                </div>
            </div>
        </div>
    </Teleport>

    <!-- <Teleport to="body">
        <div class="host-modal">
            <TeHost v-if="hostOpen" />
        </div>
    </Teleport> -->
</template>


<script setup lang='ts'>
import TeHost from './components/echHostIndex.vue'
const hostOpen = ref(true);
import dayjs from 'dayjs';
import AMapLoader from '@amap/amap-jsapi-loader';
import fireAlarm from './components/left/fireAlarm.vue';
import alarms from './components/left/alarms.vue';
import msg from './components/left/msg.vue';

import echIot from './components/right/echIot.vue';
import echTrend from './components/right/echTrend.vue';
import echMeter from './components/right/echMeter.vue';

import { Search, Close } from '@element-plus/icons-vue';
import { getfireTypeListApi, getwebsokAlarmListApi, getfireTypeApi } from '@iot/api/FireHost/echHost';
import * as equipmentApi from '@iot/api/iot/equipment/equipmentx'
// import websock from './websock';
import { useWebSocket } from './websock'
import { useFixedDeviceCategory } from '@iot/features/device-category/useFixedDeviceCategory'
import { useRoute } from 'vue-router'; const route: any = useRoute();

import { useFlvPlayer } from './flv.js';
let switchValue = ref(false);
let flvPlayer: any = null;

// 监听 switchValue 的变化
watch(switchValue, (newVal) => {
    if (newVal) {
        // 切换到视频模式时，等待DOM更新后初始化播放器
        nextTick(() => {
            initVideoPlayer();
        });
    } else {
        // 切换到地图模式时，销毁播放器
        if (flvPlayer) {
            flvPlayer.destroyPlayer();
            flvPlayer = null;
        }
    }
});

let videoLoad = ref(true);


// 初始化视频播放器
const initVideoPlayer = async () => {
    videoLoad.value = true;

    const videoElement = document.getElementById('videoPlayer') as HTMLVideoElement;
    if (!videoElement) {
        console.error('video元素未找到');
        videoLoad.value = false;
        return;
    }

    // 清理旧播放器
    if (flvPlayer) {
        flvPlayer.destroyPlayer();
        flvPlayer = null;
    }

    // 监听视频开始播放
    const handlePlaying = () => {
        console.log('视频开始播放');
        videoLoad.value = false;
        videoElement.removeEventListener('playing', handlePlaying);
    };
    videoElement.addEventListener('playing', handlePlaying);

    // 超时保护
    const timeout = setTimeout(() => {
        if (videoLoad.value) {
            console.warn('视频加载超时');
            videoLoad.value = false;
        }
    }, 8000);

    try {
        const { playFlvVideo, destroyPlayer } = useFlvPlayer();
        const player = await playFlvVideo(
            'http://61.163.60.12:50090/rtp/34020000001110000001_34020000001320000014.live.flv',
            'videoPlayer',
            {
                isLive: true,
                enableWorker: false,
                enableStashBuffer: false
            }
        );

        flvPlayer = { playFlvVideo, destroyPlayer };
        console.log('播放器创建成功');

    } catch (error) {
        console.error('视频播放失败:', error);
        videoLoad.value = false;
        videoElement.removeEventListener('playing', handlePlaying);
    } finally {
        clearTimeout(timeout);
    }
};

const open = ref(false)
const fullScreen = () => {
    open.value = !open.value
    console.log('???/');
    //   mylefChart.resize();  重置图表
}

defineExpose({
    fullScreen
})

const message = useMessage();


window._AMapSecurityConfig = {
    securityJsCode: "8fbaac82ecd3daac9b0bf2440633c577",
};
const mapRef = ref(null);
let map: any = null;

const state: any = reactive({
    map: null,
    mapMarker: () => { },
})

const initMap = async () => {
    const AMap: any = await AMapLoader.load({
        key: "f12c54b6eaa4a8ed16e49b750f92804f", // 申请好的Web端开发者Key，首次调用 load 时必填
        version: "2.0", // 指定要加载的 JSAPI 的版本，缺省时默认为 1.4.15
        plugins: ["AMap.Scale", "AMap.ToolBar", "AMap.ControlBar"], //需要使用的的插件列表，如比例尺'AMap.Scale'，支持添加多个如：['...','...']
    })
    return AMap
};
const loadMap: any = async () => {
    const AMap: any = await initMap()

    state.map = new AMap.Map(mapRef.value, {
        viewMode: "2D", // 是否为3D地图模式
        pitch: 70, //地图俯仰角度，有效范围 0 度- 83 度
        rotateEnable: true, //是否开启地图旋转交互 鼠标右键 + 鼠标画圈移动 或 键盘Ctrl + 鼠标左键画圈移动
        pitchEnable: true, //是否开启地图倾斜交互 鼠标右键 + 鼠标上下移动或键盘Ctrl + 鼠标左键上下移动
        rotation: -0, //初始地图顺时针旋转的角度
        zooms: [2, 20], //地图显示的缩放级别范围
        zoom: 15, // 初始化地图级别
        center: [112.465269, 34.613934], // 初始化地图中心点位置
        mapStyle: "amap://styles/darkblue", //设置地图的显示样式   极夜蓝 darkblue blue whitesmoke
    });

    const toolbar = new AMap.ToolBar(); //创建工具条插件实例
    state.map.addControl(toolbar); //添加工具条插件到页面
    toolbar.hide() //设置工具条隐藏

    const controlBar = new AMap.ControlBar()
    state.map.addControl(controlBar);
    controlBar.hide()


    state.mapMarker = (markerData) => {
        console.log(markerData);
        state.map.clearMap();
        markerData.map(point => {
            // 创建点标记
            const marker = new AMap.Marker({
                position: [point.longitude || 112.465269, point.latitude || 34.613934],
                icon: new AMap.Icon({
                    image: point?.image || '/mapIcon/fireHydrant.png', //Icon 的图像
                }),
                offset: new AMap.Pixel(0, -50),
                anchor: "top-center",
            });


            const text = new AMap.Text({
                text: point.deviceName + '-' + `${point?.deviceAlarm ?? '无'}`,
                offset: new AMap.Pixel(0, -50),
                anchor: "bottom-center",
                cursor: "pointer",
                angle: 0,
                zIndex: 99,
                style: {
                    "padding": "0.5rem 0.2rem",
                    "border-radius": ".25rem",
                    "background-color": "#000fff00",
                    // "width": "8rem",
                    "border-width": 0,
                    // "box-shadow": "0 2px 6px 0 rgba(114, 124, 245, .5)",
                    "text-align": "center",
                    "font-size": "14px",
                    "color": "#FEC0C2",
                    "margin-bottom": "-1.8rem",
                    "box-sizing": "border-box"
                },
                position: [point.longitude || 112.465269, point.latitude || 34.613934],
            });
            text.setMap(state.map);

            //创建圆形 Circle 实例
            // const circle = new AMap.Circle({
            //     center: new AMap.LngLat(point.longitude || 114.344394, point.latitude || 33.019022), //圆心
            //     radius: 100, //半径
            //     borderWeight: 3, //描边的宽度
            //     strokeColor: "#1DCEFF", //轮廓线颜色
            //     strokeOpacity: 1, //轮廓线透明度
            //     strokeWeight: 6, //轮廓线宽度
            //     fillOpacity: 0.4, //圆形填充透明度
            //     strokeStyle: "dashed", //轮廓线样式
            //     strokeDasharray: [10, 10],
            //     fillColor: "#1791fc", //圆形填充颜色
            //     zIndex: 5, //圆形的叠加顺序
            // });
            // state.map.add(circle);

            marker.on('click', () => {
                console.log(`点击了: ${point.name}`);
            });

            state.map.add(marker);
            state.map.panTo([point.longitude || 112.465269, point.latitude || 34.613934]);

        })
    }

}; loadMap()


const getUnitCountList = async () => {
    const res = await getfireTypeListApi({})

}; getUnitCountList()

const statusCheckList: any = ref([]);
const changeStatus = async (item) => {

    if (item.length === 0) return state.map.clearMap();
    // statusCheckList.value = [item[item.length - 1]]
    statusCheckList.value = item
    const markerData = await getfireTypeApi({ deviceAlarmType: item })
    state.mapMarker(markerData)

};


const typeCheckList: any = ref([])
const nameList: any = ref([])
const combustibleCategory = useFixedDeviceCategory('combustible', '可燃气体探测器')
const fireHostCategory = useFixedDeviceCategory('fireHost', '消防主机')
const queryParams = reactive({
    pageNo: 1,
    pageSize: 100,
    categoryId: ''
})
const changeType = async (item) => {
    if (item.length == 0) {
        typeCheckList.value = ['combustible']
    }
    else {
        typeCheckList.value = [item[item.length - 1]]
    }

    await combustibleCategory.applyCategoryFilter(queryParams)
    const data = await equipmentApi.getEquipmentPage(queryParams)
    nameList.value = data.list;
};
changeType(['combustible'])


const nameCheckList = ref([])
const changeName = (item) => {
    console.log(item);

    nameCheckList.value = item

    // return;
    const deviceItem = nameList.value.find(item => {
        if (item.deviceName === nameCheckList.value[nameCheckList.value.length - 1]) return item
    })
    if (deviceItem) {
        console.log('看看这是什么', deviceItem);
        state.mapMarker([deviceItem])
    }
    else {
        state.map.clearMap();
    }

}



/* 主机 */
const hostCheckList: any = ref([])
const hostList: any = ref([])
const getHostList = async () => {
    await fireHostCategory.applyCategoryFilter(queryParams)
    const data = await equipmentApi.getEquipmentPage(queryParams)

    hostList.value = data.list
}; getHostList()

/* 实时告警 */

const HostVisible = ref(false);
const alarmOpen = ref(false);
const total = ref(0)
const tableData = ref([])
const getAlarmList = async () => {
    const res = await getwebsokAlarmListApi({ pageNo: 1, pageSize: 50, })
    console.log(res);
    tableData.value = res.list
    total.value = res.total
};

// const { socket, socketClose } = websock()
const { socket, close } = useWebSocket()

const scoketAlarmOpen = () => {
    getAlarmList()
    alarmOpen.value = true
}

onMounted(() => {
    console.log(route);

    socket.value!.onmessage = (e: any) => {
        console.log(e.data)
        if (e.data != 'pong') {
            message.warning('告警提示！')
            scoketAlarmOpen()
        }
    }

    if (route.path.includes('token')) {
        open.value = true
    }

})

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



onUnmounted(() => {
    if (map) {
        map?.destroy();
    }

    clearInterval(stopTime)
    // console.log(socketClose());
    close()
    hostCheckList.value = []
});

</script>

<style scoped>
.Moclass {
    transform: scale(0.765, 0.8);
    margin-left: 205px;
    margin-top: 80px;

    position: fixed;
    top: 0;
    left: 0;
    z-index: 999;
}

.MoindexOpen {
    transform: scale(1);
    margin-left: 0px;
    margin-top: 0px;
}
</style>



<style scoped lang="scss">
.echHost {
    width: 100%;
    height: 100%;
    transform: scale(0.77, 0.8);
    margin-left: 200px;
    margin-top: 80px;

    position: fixed;
    top: 0;
    left: 0;
    z-index: 999;

    color: #fff;
    background: url('@iot/assets/imgs/echHost/Vector.png') 100% 100%;
    box-sizing: border-box;
}

.indexOpen {
    transform: scale(1);
    margin-left: 0px;
    margin-top: 0px;
}

// 自定义字体
@font-face {
    font-family: 'youshe';
    src: url('@iot/assets/imgs/echHost/优设标题黑.ttf') format('truetype');
}

.title {
    height: 45px;
    line-height: 45px;
    text-indent: 20px;
    font-family: 'youshe';
    font-size: 24px;
    color: #fff;

    background-image: linear-gradient(to bottom, #F4F8FF, #6BA1FF);
    background-clip: text;
    color: transparent;
}

aside {
    width: 100%;
    height: 290px;
    margin-bottom: 24px;
    background: url('@iot/assets/imgs/echHost/asideBk.png') 100% 100% no-repeat;
    box-sizing: border-box;
}

.asideTabBk {
    width: 100%;
    height: 315px;
    margin-bottom: 0px;
    background: url('@iot/assets/imgs/echHost/asideTabBk.png') 100% 100% no-repeat;
    box-sizing: border-box;
}

header {
    width: 100%;
    height: 90px;
    line-height: 90px;
    padding: 0 60px;
    background: url('@iot/assets/imgs/echHost/bt.png') 50% 100%;
    box-sizing: border-box;

    .grid-content {
        height: 100%;
        box-sizing: border-box;
    }

    .grid-left {
        font-size: 14px;

        span {
            padding: 0 10px;
        }
    }

    .grid-right {
        display: flex;
        justify-content: space-between;
        align-items: center;

        span {
            font-size: 20px;
            color: #8EC2FF;
            cursor: pointer;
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

ul::-webkit-scrollbar {
    display: none;
}

.layout {
    width: 100%;
    height: calc(100vh - 90px);
    padding: 30px 20px 20px 20px;
    box-sizing: border-box;

    .layout-left {
        width: 100%;
        box-sizing: border-box;

        .table-box {
            padding: 10px 15px;
            box-sizing: border-box;
        }
    }

    .layout-center {
        width: 100%;
        height: calc(100% - 25px);
        box-sizing: border-box;

        .mapBox {
            width: 100%;
            padding: 0.5px;
            height: 605px;
            margin-bottom: 25px;
            background-image: url('@iot/assets/imgs/echHost/mapIcon/mapBorder.png');
            background-size: 100% 100%;
            box-sizing: border-box;
        }

        .mapRef {
            width: calc(100% - 1px);
            margin: auto;
            height: calc(100% - 1px);
            // border: #1d59ff 1px solid;
            box-sizing: border-box;
            position: relative;

            .article {
                width: 100%;
                position: absolute;
                bottom: 0;
                z-index: 1;
                display: flex;
                align-items: flex-end;
                padding: 0 10px;
                justify-content: space-between;
                box-sizing: border-box;

                @keyframes inter {
                    from {
                        transform: translateX(0);
                    }

                    to {
                        transform: translateX(0px);
                    }
                }

                @keyframes slide {
                    /*  from {
                        transform: translateX(-50px);
                    }

                    to {
                        transform: translateX(0px);
                    } */

                    0% {
                        opacity: 0.3;
                    }

                    50% {
                        opacity: 1;
                    }

                    100% {
                        opacity: 0.03;
                    }
                }

                .ws-Alarm {
                    cursor: pointer;
                    width: 78px;
                    height: 54px;
                    animation: inter 0.5s forwards;
                }

                .ws-AlarmAct {
                    // animation: slide 0.5s forwards;
                    animation: slide 2s infinite;
                }

                .changeBox-host {
                    width: 140px;
                    display: flex;
                    flex-direction: column;
                    justify-content: space-between;
                    align-items: center;
                    box-sizing: border-box;

                    @keyframes animashow {
                        from {
                            opacity: 0;
                        }

                        to {
                            opacity: 1;
                        }
                    }

                    .Animashow {
                        animation: animashow 0.5s ease-in-out;
                    }

                    .changeBoxHost-group {
                        width: 100%;
                        height: 140px;
                        padding: 10px 15px;
                        box-sizing: border-box;
                        background-image: url('@iot/assets/imgs/echHost/changeBox-bg.png');
                        background-size: 100% 100%;

                        ::v-deep(.el-checkbox__label) {
                            width: calc(140px - 40px);
                            color: rgba(255, 255, 255, 0.87);
                            white-space: nowrap;
                            overflow: hidden;
                            text-overflow: ellipsis;
                        }

                        ::v-deep(.el-checkbox__inner) {
                            background-color: #ffffff00;
                            border: #1DCEFF 1px solid;
                        }
                    }

                    .changeBoxHost-img {
                        width: 140px;
                        height: 50px;
                        box-sizing: border-box;
                    }
                }


            }
        }



        .changeBox-map {
            // display: none;
            width: 100%;
            height: 315px;
            background: url('@iot/assets/imgs/echHost/tableBk.png') no-repeat;
            background-size: cover;
            box-sizing: border-box;

            .changeBox {
                width: 100%;
                height: calc(100% - 40px);
                display: flex;
                justify-content: space-between;
                box-sizing: border-box;

                .changeBox-item {
                    flex: 1;
                    padding: 20px 0;
                    box-sizing: border-box;

                    .changeBox-group {
                        width: 135px;
                        height: 130px;
                        padding: 10px 15px;
                        margin: 0 auto;
                        background-image: url('@iot/assets/imgs/echHost/changeBox-bg.png');
                        background-size: 100% 100%;
                        box-sizing: border-box;

                        ::v-deep(.el-checkbox__label) {
                            width: calc(135px - 40px);
                            color: rgba(255, 255, 255, 0.87);
                            white-space: nowrap;
                            overflow: hidden;
                            text-overflow: ellipsis;
                        }

                        ::v-deep(.el-checkbox__inner) {
                            background-color: #ffffff00;
                            border: #1DCEFF 1px solid;
                        }
                    }

                    .imgs {
                        width: 185px;
                        height: 105px;
                        margin: 0 auto;
                        box-sizing: border-box;
                    }
                }
            }
        }
    }

    .layout-right {
        width: 100%;

        .ech-box {
            width: 100%;
            height: calc(100% - 45px);
            box-sizing: border-box;
        }
    }
}

::v-deep(.el-table) {
    --el-table-bg-color: #ffffff00;
    --el-table-tr-bg-color: #00000000;
    color: rgba(255, 255, 255, 0.85);
    --el-table-border-color: none;
}


::v-deep(.el-table th) {
    color: rgba(255, 255, 255, 0.85);
    background: #041D3D;
}


::v-deep(.el-table td.el-table__cell, .el-table th.el-table__cell.is-leaf) {
    border: none;
}


::v-deep(.el-table tr:nth-child(odd)) {
    background: rgba(0, 111, 255, 0.2);
}

.tableRowClassName {
    ::v-deep(tr:first-child) {
        background: rgba(255, 0, 0, 0.15) !important;
        color: red;
    }
}

::v-deep(.el-table--enable-row-hover .el-table__body tr:hover > td) {
    background: rgba(0, 111, 255, 0);
}
</style>


<style scoped lang="scss">
.host-modal {
    position: fixed;
    z-index: 999;
    top: 120px;
    left: 0;
    width: 100vw;
    height: calc(100vh - 0px);
    background-color: #000000;
    // background: linear-gradient( 180deg, rgba(92,152,255,0.22) 0%, rgba(92,168,255,0) 100%);

}


.alarm-modal {
    position: fixed;
    z-index: 999;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    background-color: #00000099;

    .modal-content {
        margin: 0 auto;
        margin-top: 20vh;
        width: 620px;
        height: 370px;
        text-align: center;
        background-image: url('@iot/assets/imgs/echHost/alarm-modal.png');
        background-size: 100% 100%;
        box-sizing: border-box;

        .model-head {
            width: 100%;
            height: 70px;
            color: #fff;
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: linear-gradient(180deg, rgba(0, 119, 255, 0.49) 0%, rgba(184, 154, 255, 0) 100%);
            box-sizing: border-box;

            .model-nbsp {
                flex: 1;
            }

            .model-tit {
                flex: 8;
                font-size: 20px;
            }

            .model-close {
                flex: 1;
                cursor: pointer;

                .model-close-btn {
                    margin: 0 auto;
                    width: 30px;
                    height: 30px;
                    background-image: url('@iot/assets/imgs/echHost/close.png');
                    background-size: 100% 100%;
                }
            }
        }

        .model-body {
            width: 100%;
            padding: 10px 20px;
            box-sizing: border-box;
        }

        .model-foot {
            color: #fff;
            width: 100%;
            font-size: 14px;
            padding: 10px 20px;
        }
    }
}

.switchBox {
    position: absolute;
    top: 0px;
    left: calc(50% - 100px);
    width: 200px;
    height: 60px;
    z-index: 999;
    // background-color: #fff;
    text-align: center;
}

:deep(.el-switch__core) {
    background: #409eff !important;
    /* 未选中颜色 */
}

:deep(.el-switch.is-checked .el-switch__core) {
    background: #1DCEFF !important;
    /* 选中颜色 */
}

.videoBox>video {
    width: 100%;
    height: 100%;
}

.videoBox {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
}

.videoLoading {
    color: #fff;
    text-align: center;
    display: flex;
    align-items: center;
}

.videoLoading>div {
    width: 100%;
    margin-top: 300px;
}
</style>
