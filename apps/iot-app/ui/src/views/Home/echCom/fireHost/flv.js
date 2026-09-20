// hooks/useFlvPlayer.js
import flvjs from 'flv.js'

export function useFlvPlayer() {
  let player = null

  /**
   * 播放FLV视频
   * @param {string} url - 视频流地址
   * @param {string} videoElementId - 视频元素的ID
   * @param {Object} options - 可选配置
   * @returns {Promise} 返回播放器实例
   */
  const playFlvVideo = (url, videoElementId, options = {}) => {
    return new Promise((resolve, reject) => {
      const videoElement = document.getElementById(videoElementId)

      if (!videoElement) {
        reject(new Error(`未找到ID为 ${videoElementId} 的视频元素`))
        return
      }

      // 如果已有播放器实例，先销毁
      if (player) {
        destroyPlayer()
      }

      // 检查浏览器是否支持FLV.js
      if (!flvjs.isSupported()) {
        reject(new Error('当前浏览器不支持flv.js'))
        return
      }

      // 默认配置
      const defaultConfig = {
        type: 'flv', // 媒体类型
        url: url, // 视频地址
        isLive: true, // 是否直播流
        cors: true, // 是否支持跨域
        enableWorker: true, // 启用worker
        enableStashBuffer: false, // 直播流建议关闭缓冲
        stashInitialSize: 128 // 初始缓冲大小
      }

      // 合并配置
      const config = { ...defaultConfig, ...options }

      try {
        // 创建flv.js播放器
        player = flvjs.createPlayer(config)

        // 绑定媒体元素
        player.attachMediaElement(videoElement)

        // 加载视频
        player.load()

        // 开始播放
        player.play()

        // 监听播放成功
        player.on(flvjs.Events.PLAYING, () => {
          console.log('视频开始播放')
          resolve(player)
        })

        // 监听错误
        player.on(flvjs.Events.ERROR, (error) => {
          console.error('播放错误:', error)
          reject(error)
        })
      } catch (error) {
        reject(error)
      }
    })
  }

  /**
   * 销毁播放器
   */
  const destroyPlayer = () => {
    if (player) {
      try {
        player.pause()
        player.unload()
        player.detachMediaElement()
        player.destroy()
      } catch (error) {
        console.error('销毁播放器错误:', error)
      }
      player = null
    }
  }

  /**
   * 暂停播放
   */
  const pause = () => {
    if (player) {
      player.pause()
    }
  }

  /**
   * 恢复播放
   */
  const resume = () => {
    if (player) {
      player.play()
    }
  }

  return {
    playFlvVideo,
    destroyPlayer,
    pause,
    resume,
    getPlayer: () => player
  }
}
