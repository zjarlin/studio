<template>
  <ContentWrap>
    <el-button type="primary" @click="$router.push('/Electricity/civil/index')">
      <Icon class="mr-5px" icon="fa:mail-reply" /> 返回
    </el-button>
    <div style="background-color: aqua;margin: 20px 0;box-sizing: border-box;">
      <el-descriptions title="" :column="4" label-class-name="my_label">
        <el-descriptions-item label="所属产品">{{ equipmentData.productName }}</el-descriptions-item>
        <el-descriptions-item label="设备名称">{{ equipmentData.deviceName }}</el-descriptions-item>
        <el-descriptions-item label="设备标识"> {{ equipmentData.deviceKey }}</el-descriptions-item>
        <el-descriptions-item label="设备状态">
          <dict-tag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="equipmentData.state" />
        </el-descriptions-item>
        <el-descriptions-item label="产品类型">
          <dict-tag :type="DICT_TYPE.IOT_PRODUCT_DEVICE_TYPE" :value="equipmentData.deviceType" />
        </el-descriptions-item>
        <el-descriptions-item label="合闸状态">{{ equipmentData.deviceStatus === 0 ? ' 合闸' : '分闸' }}</el-descriptions-item>
        <el-descriptions-item label="激活时间">{{ formatTime(equipmentData.activeTime, 'yyyy-MM-dd HH:mm:ss')
        }}</el-descriptions-item>
        <el-descriptions-item label="上线时间">{{ formatTime(equipmentData.onlineTime, 'yyyy-MM-dd HH:mm:ss')
        }}</el-descriptions-item>
        <el-descriptions-item label="心跳时间">
          {{ equipmentData.keepaliveTime }}</el-descriptions-item>
        <el-descriptions-item label="累计用电量">{{ equipmentData.deviceEnergy || 0 }} kw·h</el-descriptions-item>
      </el-descriptions>
    </div>

    <div class="tabs-box" style="display: flex;">
      <div v-for="(itme, index) in tabsList" :key="index" class="tab" :class="activeTab == index ? 'activeTab' : ''"
        @click="activeTab = index">
        {{ itme }}
      </div>
    </div>

    <main style="padding: 20px 0;">
      <aside style="position: relative;" v-show="activeTab == 0">
        <div class="chart" ref="chart"></div>
        <div style="position: absolute;right: 0;top: 10px;">
          <label>日期选择：</label><el-date-picker v-model="dayEnergyData.staticsDay" :disabled-date="disabledDate"
            type="date" value-format="YYYY-MM-DD" @change="dateEchar" placeholder="Pick a day" />
        </div>
      </aside>
      <aside v-show="activeTab == 1">
        <div style="text-align: right;padding-bottom: 10px;"><span>数据更新时间：{{ dayEnergyData.staticsDay }}</span></div>
        <div class="card">
          <el-card class="box-card" shadow="never" v-for="(item, index) in byDeviceList" :key="index">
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
    </main>
  </ContentWrap>
</template>

<script setup lang='ts'>
import * as echarts from 'echarts';
import { formatTime } from '@/utils'
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import * as equipmentApi from '@/api/equipment/equipmentx/index';
import { getByDeviceId, getdayEnergy } from '@/api/Electricity/civil';
import dayjs from 'dayjs';


const message = useMessage() // 消息弹窗
const route: any = useRoute();
// 获取设备信息
const equipmentData = ref<any>({});
const getEquipment = async () => {
  equipmentData.value = await equipmentApi.getEquipment(route.query?.id) || {};
}


// tabs模块
const activeTab = ref(0);
const tabsList = reactive([
  '用能信息',
  '电参量',
]);


// 电表
const chart = ref(null);
let myChart: any = null;
let xData: any = ref([]);
let yData: any = ref([]);
const total = ref(0);

const chartFn = () => {

  myChart = echarts.init(chart.value);
  myChart.setOption({
    // backgroundColor: "#111c4e",
    title: {
      text: `日用电: ${total.value}kw·h`,
      textStyle: {
        color: '#00000085',
        fontSize: 16
      }
    },
    color: ['#3398DB'],
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(0, 0, 0, 0.7)',
      borderColor: '#00c9ff',
      borderWidth: 1,
      textStyle: {
        color: '#fff',
        fontSize: 14
      },
      formatter: (params) => {
        const date = dayEnergyData.staticsDay;
        const time = params[0].name;
        const value = params[0].value;
        return `
                  <div style="margin-bottom:5px;font-weight:bold">${date}</div>
                  <div>时间段: ${time}</div>
                  <div>用电量: <span style="color:#00c9ff;font-weight:bold">${value} kWh</span></div>
                `;
      }
    },
    legend: {
      data: ['直接访问', '背景'],
      show: false
    },
    grid: {
      left: '0.5%',
      right: '1%',
      bottom: '5%',
      top: '15%',
      height: '85%',
      containLabel: true,
    },
    xAxis: [{
      type: 'category',
      gridIndex: 0,
      data: xData.value,
      axisTick: {
        alignWithLabel: false
      },
      axisLine: {
        lineStyle: {
          color: '#0c3b71'
        }
      },
      axisLabel: {
        show: true,
        color: 'rgb(170,170,170)',
        fontSize: 16
      }
    }],
    yAxis: [{
      type: 'value',
      gridIndex: 0,
      splitLine: {
        // show: false
      },
      axisTick: {
        show: false
      },
      min: 0,
      // max: 100,
      axisLine: {
        lineStyle: {
          color: '#0c3b71'
        }
      },
      // axisLabel: {
      //   color: 'rgb(170,170,170)',
      //   formatter: '{value} %'
      // }
    },
    {
      type: 'value',
      gridIndex: 0,
      min: 0,
      max: 100,
      splitNumber: 12,
      splitLine: {
        show: false
      },
      axisLine: {
        show: false
      },
      axisTick: {
        show: false
      },
      axisLabel: {
        show: false
      },
      splitArea: {
        show: true,
        areaStyle: {
          color: ['rgba(250,250,250,0.0)', 'rgba(250,250,250,0.05)']
        }
      }
    }
    ],
    series: [{
      name: '合格率',
      type: 'bar',
      // showBackground: true,
      barWidth: '25%',
      xAxisIndex: 0,
      yAxisIndex: 0,
      itemStyle: {
        normal: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{
            offset: 0,
            color: '#00BFFF'
          }, {
            offset: 0.1,
            color: '#4169E133'
          }, {
            offset: 0.9,
            color: '#4169E1'
          }, {
            offset: 1,
            color: '#4169E1'
          }]),
          barBorderRadius: [0, 0, 0, 0],

        },
      },
      /* backgroundStyle: {
        borderColor: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [{
            offset: 0, color: '#52809E00'// 0% 处的颜色
          }, {
            offset: 0.4, color: '#52809E'// 0% 处的颜色
          }, {
            offset: 0.8, color: 'rgba(62, 92, 111, 0.1)' // 100% 处的颜色
          }],
          global: false // 缺省为 false
        },
        borderWidth: 40,
        opacity: '0.1'
      }, */
      data: yData.value,
      zlevel: 11,
    }]
  });
}


const dayEnergyData = reactive({
  deviceId: route.query?.id, // 设备id
  staticsDay: dayjs().format("YYYY-MM-DD"), // 日期
  labelName: "YGDN", // 标签名称
})

const disabledDate = (current: dayjs.Dayjs) => {
  return current && current > dayjs().endOf('day');
}
const dateEchar = async () => {
  console.log(dayEnergyData);
  const data = await getdayEnergy(dayEnergyData)
  console.log(data);
  if (data.length > 0) {

    xData.value = [];
    yData.value = [];
    data.map((a: any) => {
      xData.value.push(a.name);
      yData.value.push(Number(a.value));
    });

    total.value = yData.value.reduce((a: any, b: any) => a + b, 0)
    chartFn()
  } else {
    message.info("暂无数据")
  }

}

const byDeviceList: any = ref({})
const byDeviceId = async () => {
  const data = await getByDeviceId({ deviceId: route.query?.id })

  byDeviceList.value = data;

}

onMounted(() => {
  getEquipment()
  dateEchar()
  byDeviceId()
})

</script>


<style lang="scss" scoped>
.chart {
  width: 100%;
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
    // height: 250px;
    height: auto;
    box-sizing: border-box;

    .item {
      padding: 5px 0;
    }
  }
}

.tabs-box {
  display: flex;
  width: 100%;
  border-bottom: 1px solid #ccc;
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
