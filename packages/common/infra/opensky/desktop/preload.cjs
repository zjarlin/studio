'use strict'

const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, callback) {
  if (typeof callback !== 'function') throw new TypeError('callback 必须是函数')
  const listener = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('stdDesktopControl', Object.freeze({
  version: 1,
  start: (payload) => ipcRenderer.invoke('std-desktop:start', payload),
  stop: (sessionId) => ipcRenderer.invoke('std-desktop:stop', sessionId),
  capture: (sessionId) => ipcRenderer.invoke('std-desktop:capture', sessionId),
  act: (payload) => ipcRenderer.invoke('std-desktop:act', payload),
  cancel: (sessionId) => ipcRenderer.invoke('std-desktop:cancel', sessionId),
  setAgentEnabled: (payload) => ipcRenderer.invoke('std-desktop:set-agent', payload),
  onEvent: (callback) => subscribe('std-desktop:event', callback),
}))

contextBridge.exposeInMainWorld('stdBrowserControl', Object.freeze({
  version: 1,
  start: (payload) => ipcRenderer.invoke('std-browser:start', payload),
  stop: (sessionId) => ipcRenderer.invoke('std-browser:stop', sessionId),
  capture: (sessionId) => ipcRenderer.invoke('std-browser:capture', sessionId),
  observe: (sessionId) => ipcRenderer.invoke('std-browser:observe', sessionId),
  act: (payload) => ipcRenderer.invoke('std-browser:act', payload),
  cancel: (sessionId) => ipcRenderer.invoke('std-browser:cancel', sessionId),
  setAgentEnabled: (payload) => ipcRenderer.invoke('std-browser:set-agent', payload),
  onEvent: (callback) => subscribe('std-browser:event', callback),
}))
