<template>
    <div class="echIndex">
        <div class="tabs-box">
            <div class="tabs" v-for="(item, index) in tabsList" :key="index" :class="tabIndex == index ? 'tabsAct' : ''"
                @click="initTabs(index)">
                <span>{{ item }}</span>
            </div>
        </div>
        <div class="echTrend" ref="echTrend"></div>
    </div>
</template>

<script setup lang='ts'>
import * as echarts from 'echarts';
import { getfirefighthingDeviceListApi, getfirefighthingDeviceHistoryListApi } from '@iot/api/FireHost/echHost';



const tabsList = ['当日告警', '七天告警']
const tabIndex = ref(0)
const initTabs = async (index: number) => {
    tabIndex.value = index;

    try {
        let res;
        if (index === 0) {
            res = await getfirefighthingDeviceListApi(params)
        } else {
            res = await getfirefighthingDeviceHistoryListApi(params)
        }
        initEcharts([...Object.keys(res)], [...Object.values(res)])

    } finally {
    }
}

const echTrend = ref<HTMLElement | null>(null);
const initEcharts = (dataX,myData) => {
    // const dataX = ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"]
    // const data = [
    //     [30, 20, 30, 40, 10, 20],
    // ];

    const myChart = echarts.init(echTrend.value);
    myChart.setOption({
        tooltip: {
            trigger: 'axis',
            backgroundColor: 'rgba(30, 30, 30, 0.85)',
            borderColor: '#555',
            textStyle: {
                color: '#fff'
            },
        },
        grid: {
            left: 15,
            right: '5%',
            bottom: '3%',
            top: '20%',
            containLabel: true
        },
        xAxis: {
            type: 'category',
            boundaryGap: false,
            data: dataX,
            axisLine: {
                lineStyle: {
                    color: '#999',
                }
            },
            axisTick: {
                show: false
            },
            axisLabel: {
                fontSize: 10,
                color: '#B4C0CC',
            }
        },
        yAxis: {
            type: 'value',
            axisLine: {
                show: false
            },
            axisLabel: {
                fontSize: 10,
                color: '#B4C0CC',
            },
            splitLine: {
                lineStyle: {
                    color: '#e5e7eb',
                    type: 'dashed',
                    width: 1,
                    opacity: 0.2,
                    dashOffset: 5
                }
            }
        },
        series: [
            {
                name: '告警数',
                type: 'line',
                smooth: true,
                symbol: 'circle',
                symbolSize: 10,
                showSymbol: false,
                lineStyle: {
                    width: 1.5,
                    color: '#0783FA'
                },
                areaStyle: {
                    color: {
                        type: 'linear',
                        x: 0,
                        y: 0,
                        x2: 0,
                        y2: 1,
                        colorStops: [
                            { offset: 0, color: '#1185F080' },
                            { offset: 0.8, color: 'rgba(84, 112, 198, 0.05)' }
                        ]
                    }
                },
                data: myData
            },

        ],
        animation: true,
        animationDuration: 1500,
        animationEasing: 'cubicOut'
    });
}



const params = reactive({
    pageNo: 1,
    pageSize: 10,
});



onMounted(() => {
    initTabs(0)

})

</script>

<style scoped lang="scss">
.echIndex {
    width: 100%;
    height: 100%;
    padding: 10px 15px;
    box-sizing: border-box;
}

.tabs-box {
    width: 100%;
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
        background: url('@iot/assets/imgs/echHost/tab.png') 100% 100%;
    }

    .tabsAct {
        color: #1DCEFF;
        background: url('@iot/assets/imgs/echHost/tabAct.png') 100% 100%;
    }
}

.echTrend {
    width: 100%;
    height: calc(100% - 40px);
    box-sizing: border-box;
}
</style>