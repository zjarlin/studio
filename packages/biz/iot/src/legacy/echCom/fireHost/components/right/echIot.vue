<template>
    <div class="echIndex">
        <div v-loading="loading" class="echIot" ref="echIot"></div>
    </div>
</template>

<script setup lang='ts'>
import * as echarts from 'echarts';
import { getStatusCountApi } from '@iot/api/FireHost/echHost';


const echIot = ref<HTMLElement | null>(null);

const initEcharts = (myData: any = []) => {
    const myChart = echarts.init(echIot.value);


    /* let myData = [
        {
            name: "正常",
            value: 72,
            itemStyle: {
                color: "rgba(44,168,255,1)",
            }
        },
        {
            name: "离线",
            value: 48,
            itemStyle: {
                color: "#F6D365",
            },
        },
        {
            name: "报警",
            value: 44,
            itemStyle: {
                color: "#F77062",
            },
        },
    ]; */
    let legendData = [
        {
            name: "正常",
            value: 72,
            itemStyle: {
                color: "#2ca8ff",
            }
        },
        {
            name: "离线",
            value: 48,
            itemStyle: {
                color: "#F6D365"
            },
        },
        {
            name: "告警",
            value: 44,
            itemStyle: {
                color: "#e64d67"
            },
        },
    ];

    myChart.setOption({
        tooltip: {
            trigger: "item",
        },
        title: {
            text: `${total.value}`,
            subtext: '设备总数',
            left: '23%',
            top: 'center',
            itemGap: 0,
            subtextStyle: {
                color: '#fff',
                fontSize: 14,
            },
            textStyle: {
                color: '#59AFFF',
                fontSize: 32,
            },
            textAlign: 'center',
        },
        legend: {
            show: true,
            type: "scroll",
            orient: "vertical",
            right: "3%",
            top: "center",
            icon: "circle",
            itemWidth: 15,
            itemHeight: 15,
            itemGap: 30,
            data: legendData,
            formatter: (name) => {
                let value = 0;
                let percent = '';
                for (let i = 0; i < myData.length; i++) {
                    if (myData[i].name === name) {
                        value = myData[i].value;
                        percent = myData[i].percent;
                    }
                }

                let arr = [
                    "{cirlce|}",
                    "{name|" + name + "}",
                    "{value|" + value + "个}",
                    // "{rate|" + ((target / total) * 100).toFixed(0) + "%}",
                    "{rate|" + percent + "%}",

                ];
                return arr.join("  ");
            },
            textStyle: {
                rich: {
                    name: {
                        width: 50,
                        fontSize: 14,
                        fontWeight: 400,
                        verticalAlign: "center",
                        padding: [4, 0, 0, 0],
                        color: "#fff",
                    },
                    value: {
                        color: "#fff",
                        verticalAlign: "center",
                        fontSize: 14,
                        padding: [4, 0, 0, 0],
                    },
                    rate: {
                        width: 50,
                        fontSize: 14,
                        padding: [5, 0, 0, 20],
                        color: "#EDFDFF",
                    },
                },
            },
        },

        series: [
            {
                type: "pie",
                radius: ['60%', '75%'],
                silent: true,
                center: ['25%', '50%'],
                avoidLabelOverlap: false,
                label: {
                    show: false,
                },
                data: myData,
            },
        ],
    })
}


const loading = ref(false);
const total = ref(0);
const params = reactive({
    pageNo: 1,
    pageSize: 10,
});



const getStatusCount = async () => {
    loading.value = true
    try {
        const res: any = await getStatusCountApi(params)
        console.log('222', res)
        total.value = res.total
        initEcharts(res.list)
    } finally {
        loading.value = false
    }
}

onMounted(async () => {
    await getStatusCount()

})

</script>

<style scoped>
.echIndex {
    width: 100%;
    height: 100%;
    padding: 10px 15px;
    box-sizing: border-box;
}

.echIot {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
}
</style>