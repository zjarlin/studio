<template>
    <ContentWrap>
        <el-button type="primary" @click="$router.replace('/MeterReading/incoming/index')">
            <Icon class="mr-5px" icon="fa:mail-reply" /> 返回
        </el-button>
        <div style="margin-top: 20px;box-sizing: border-box;">
            <el-descriptions title="配电柜详情" :column="4" label-class-name="my_label">
                <el-descriptions-item label="所属产品">{{ equipmentData.productName }}</el-descriptions-item>
                <el-descriptions-item label="设备名称">{{ equipmentData.deviceName }}</el-descriptions-item>
                <el-descriptions-item label="设备标识"> {{ equipmentData.deviceKey }}</el-descriptions-item>
                <el-descriptions-item label="设备状态">
                    <dict-tag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="equipmentData.state" />
                </el-descriptions-item>
                <!-- <el-descriptions-item label="产品类型">
                    <dict-tag :type="DICT_TYPE.IOT_PRODUCT_DEVICE_TYPE" :value="equipmentData.deviceType" />
                </el-descriptions-item> -->
                <el-descriptions-item label="产品类型">
                    <DeviceCategoryTag :row="equipmentData" />
                </el-descriptions-item>
                <el-descriptions-item label="心跳时间">
                    {{ equipmentData.keepaliveTime }}</el-descriptions-item>
                <el-descriptions-item label="激活时间">{{ formatTime(equipmentData.activeTime, 'yyyy-MM-dd HH:mm:ss')
                }}</el-descriptions-item>
                <el-descriptions-item label="上线时间">{{ formatTime(equipmentData.onlineTime, 'yyyy-MM-dd HH:mm:ss')
                }}</el-descriptions-item>
            </el-descriptions>
        </div>
    </ContentWrap>

    <ContentWrap>
        <div class="tabs-box">
            <div v-for="(itme, index) in tabsList" :key="index" class="tab"
                :class="activeTab == index ? 'activeTab' : ''" @click="activeTab = index">
                {{ itme }}
            </div>
        </div>
    </ContentWrap>
    <!-- <ContentWrap v-if="activeTab == 0">
        <el-date-picker v-model="dayEnergyData.time" :disabled-date="disabledDate" type="date" value-format="YYYY-MM-DD"
            @change="dateEchar" placeholder="Pick a day" />
    </ContentWrap> -->
    <ContentWrap>
        <aside style="width: 100%;box-sizing: border-box;" v-show="activeTab == 0">
            <el-date-picker v-model="dayEnergyData.time" :disabled-date="disabledDate" type="date"
                value-format="YYYY-MM-DD" @change="dateEchar" placeholder="Pick a day" />
            <div class="chart" ref="chart"></div>
        </aside>
        <aside v-show="activeTab == 1">
            <div style="text-align: right;padding-bottom: 10px;">
                <span>数据更新时间：{{ dayjs().format("YYYY-MM-DD") }}</span>
            </div>
            <div class="card">
                <el-card class="box-card" header-class="myCard-header" shadow="never"
                    v-for="(item, index) in byDeviceList" :key="index">
                    <template #header>
                        <div class="card-header">
                            <span>{{ item.name }}</span>
                        </div>
                    </template>
                    <div class="text item" v-for="(i, ind) in item.data" :key="ind">
                        <span>{{ i.name }}: </span>
                        <span>{{ i.value }} </span>
                        <span> {{ i.unit }}</span>
                    </div>
                </el-card>
            </div>
        </aside>
        <aside v-show="activeTab == 2">
            <el-card class="box-cardTwo" shadow="never" v-for="(item, index) in AlarmList" :key="index">
                <div class="text item">
                    <span>{{ item.deviceName }} </span>
                    <span style="color: coral;">
                        <el-icon>
                            <WarnTriangleFilled />
                        </el-icon>
                        {{ item.alarmContent }}
                    </span>
                    <span> {{ formatTime(item.alarmTime, 'yyyy-MM-dd HH:mm:ss') }}</span>
                </div>
            </el-card>
        </aside>
    </ContentWrap>


</template>

<script setup lang='ts'>
import * as echarts from 'echarts';
import { formatTime } from '@/utils'
import { WarnTriangleFilled } from '@element-plus/icons-vue'
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import DeviceCategoryTag from '@/components/DeviceCategoryTag/index.vue'
import * as equipmentApi from '@/api/equipment/equipmentx/index';
import dayjs from 'dayjs';
import { getAlarm, getHistory, getByCabinetId } from '@/api/MeterReading/incoming/index';


const message = useMessage() // 消息弹窗
const route: any = useRoute();
// 获取设备信息
const equipmentData = ref<any>({});
const getEquipment = async () => {
    equipmentData.value = await equipmentApi.getEquipment(route.query?.id) || {}
}


// tabs模块
const activeTab = ref(0);
const tabsList = reactive([
    '历史曲线',
    '实时数据',
    '告警信息'
]);


// 电表
const chart = ref(null);
let myChart: any = null;
const readonly: any = ref([
    '#98FB98', '#7FFFD4',
    '#0000FF', '#00FFFF',
    '#FFD700', '#FF4500',
])
const chartFn = (topLabel: any, xData: any, data: any) => {

    myChart = echarts.init(chart.value);
    myChart.setOption({
        legend: {
            show: true,
            x: 'right',
            y: '10',
            itemWidth: 25,
            itemHeight: 15,
            itemGap: 20,
            textStyle: {
                color: '#00000085',
                fontSize: 15
            },
            data: topLabel
        },
        tooltip: {
            trigger: 'axis',
            backgroundColor: 'rgba(0, 0, 0, 0)',
            borderColor: '#00c9ff',
            borderWidth: 1,
            /* textStyle: {
                color: '#00000085',
                fontSize: 14
            }, */
            formatter: (params) => {
                console.log(params);
                return params.map((item: any) => {
                    return `
                    <div><span>时间：${item.name}</span></div>
                    <div><span>${item.marker}</span> ${item.seriesName}: <span style="color:#00c9ff;font-weight:bold">${item.value} kWh</span></div>
                `;
                }).join('');
            },
            // formatter: '{b}<br />{a0}: {c0}<br />{a1}: {c1}<br />{a2}: {c2}<br />{a3}: {c3}<br />{a4}: {c4}',


            axisPointer: {
                type: 'shadow',
                label: {
                    backgroundColor: '#6a7985'
                }
            },
            textStyle: {
                color: 'rgba(0,0,0,1)',
                fontStyle: 'normal',
                fontFamily: '微软雅黑',
                fontSize: 12,
            }
        },
        grid: {
            top: '10%',
            left: '2%',
            right: '2%',
            bottom: '2%',
            containLabel: true
        },
        xAxis: [{
            type: 'category',
            axisLine: {
                show: true
            },
            splitArea: {
                // show: true,
                color: '#f00',
                lineStyle: {
                    color: '#f00'
                },
            },
            axisLabel: {
                color: '#00000085',
                fontSize: 15
            },
            splitLine: {
                show: false
            },
            boundaryGap: false,
            data: xData,
        }],

        yAxis: [{
            type: 'value',
            splitNumber: 4,
            splitLine: {
                show: true,
                lineStyle: {
                    color: 'rgba(255,255,255,0.1)'
                }
            },
            axisLine: {
                show: true,
            },
            axisLabel: {
                show: true,
                margin: 20,
                textStyle: {
                    color: '#00000085',
                    fontSize: 15
                },
            },
            axisTick: {
                show: true,
            },
        }],
        series: data
    });
}


const dayEnergyData = reactive({
    deviceId: route.query?.id, // 设备id
    time: dayjs().format("YYYY-MM-DD"), // 日期
})

const disabledDate = (current: dayjs.Dayjs) => {
    return current && current > dayjs().endOf('day');
}
const dateEchar = async () => {
    const data = await getHistory(dayEnergyData)

    if (data?.data == '未查询到数据') {
        message.info("暂无数据")

    } else {
        // 过滤掉数据name为tiem的数据
        const yData: any = data?.data.yData.filter((item: any) => {
            return item.name != 'create_time'
        })
        const topLabel: any = ref([])
        yData.map((item: any) => {
            topLabel.value.push(item.name)
        })
        const Data: any = yData.map((item: any, index: any) => {
            return {
                name: item.name,
                type: 'line',
                data: item.data,
                smooth: false,
                symbol: "circle", //标记的图形为实心圆
                symbolSize: 10, //标记的大小

                itemStyle: {
                    normal: {
                        color: readonly.value[index],
                        lineStyle: {
                            color: readonly.value[index],
                            width: 1,
                            borderColor: 'rgba(255, 234, 0, 0.5)',  //圆点透明 边框
                            borderWidth: 5
                        }
                    }
                }
            }
        })

        chartFn(topLabel.value, data?.data.xData, Data)

    }

}

const byDeviceList: any = ref({})
const byDeviceId = async () => {
    const data = await getByCabinetId({ deviceId: route.query?.id })
    console.log(data);

    byDeviceList.value = data;
}

const AlarmList: any = ref({})
const Alarm = async () => {
    const params = {
        pageNo: 1,
        pageSize: 10,
        deviceId: route.query?.id,
    }
    const data = await getAlarm(params)

    AlarmList.value = data.list;

}

onMounted(() => {
    getEquipment()
    dateEchar()
    byDeviceId()
    Alarm()
})

</script>


<style lang="scss" scoped>
.chart {
    width: 100%;
    min-width: 1600px;
    height: 500px;
    box-sizing: border-box;
}

.card {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    grid-gap: 10px;
    box-sizing: border-box;

    .box-card {
        height: 250px;
        height: auto;
        box-sizing: border-box;

        .item {
            padding: 5px 0;
        }

        ::v-deep(.el-card__header) {
            color: #fff;
            background-color: #27c4ac;
        }
    }
}

.box-cardTwo {
    height: auto;
    box-sizing: border-box;
    border: #ffeb0e solid 1px;
    margin-bottom: 10px;
    background-color: #ffeb0e05;

    .item {

        span {
            padding: 5px 0;
            font-weight: 500;
            display: block;
        }

    }
}

.tabs-box {
    display: flex;
    width: 100%;
    // border-bottom: 1px solid #ccc;
    text-align: center;
    align-items: center;
    box-sizing: border-box;

    .tab {
        cursor: pointer;
        width: 100px;
        height: 35px;
        padding: 5px 10px;
        box-sizing: border-box;
    }

    .activeTab {
        background-color: aliceblue;
        color: rgb(0, 110, 255);
        border-bottom: 1px solid #e1e1e1;
    }
}
</style>
