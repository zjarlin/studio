import { getAccessToken } from '@/utils/auth'
import { ElNotification } from 'element-plus'


const message = useMessage();

const ws_url = ref(import.meta.env.VITE_WS_URL + `${getAccessToken()}`);

// 最大重连数
const max_retry_times = 5
let retry_times = 0
const isClose = ref(false)
const websock = () => {
    const socket: any = ref(new WebSocket(ws_url.value));

    socket.value.onopen = () => {
        console.log('websocket连接成功')
        retry_times = 0
        isClose.value = false
    }
    socket.value.onmessage = (e: any) => {
        /* ElNotification({
            title: '实时告警',
            message: '当前有设备告警，请前往可视化页查看！',
            duration: 0,
        }) */
    }
    socket.value.onerror = (e: any) => {
        console.log('websocket连接失败：', e)
        message.error('连接失败，请检查网络！')
    }
    socket.value.onclose = () => {
        console.log('websocket已关闭')
        if (isClose.value) return
        const stopInt = setInterval(() => {
            if (retry_times < max_retry_times) {
                console.log('第' + retry_times + '次重连')
                websock()
                retry_times++
            } else {
                message.error('重连失败，请检查网络！')
                socketClose()
                clearInterval(stopInt)
            }
        }, 3000)
    }
    const socketClose = () => {
        isClose.value = true
        socket.value.close()
    }
    return { socket, socketClose }
}

export default websock;