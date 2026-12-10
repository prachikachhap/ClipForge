const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("clipforgeDesktop", {
  platform: process.platform,
  retryConnection: () => ipcRenderer.invoke("clipforge:retry"),
  startDockerStack: () => ipcRenderer.invoke("clipforge:start-stack"),
  getStatus: () => ipcRenderer.invoke("clipforge:status"),
  pickVideo: (allowMultiple = false) => ipcRenderer.invoke("clipforge:pick-video", allowMultiple),
});
