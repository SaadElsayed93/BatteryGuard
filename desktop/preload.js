const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bgHub', {
  getState: () => ipcRenderer.invoke('get-state'),
  onStateUpdated: (cb) => ipcRenderer.on('hub-state-updated', (_, state) => cb(state)),
  regeneratePin: () => ipcRenderer.invoke('regenerate-pin'),
  updateHub: (patch) => ipcRenderer.invoke('update-hub', patch),
  updateHousehold: (patch) => ipcRenderer.invoke('update-household', patch),
  updatePackages: (patch) => ipcRenderer.invoke('update-packages', patch),
  updateDevicePolicy: (deviceId, patch) => ipcRenderer.invoke('update-device-policy', { deviceId, patch }),
  sendRemoteAlert: (deviceId, title, message) => ipcRenderer.invoke('send-remote-alert', { deviceId, title, message }),
  removeDevice: (deviceId) => ipcRenderer.invoke('remove-device', deviceId),
  clearAlerts: () => ipcRenderer.invoke('clear-alerts'),
  listUsbDevices: () => ipcRenderer.invoke('usb-list'),
  syncUsbDevice: (serial) => ipcRenderer.invoke('usb-sync', serial),
  installApkToDevice: (serial) => ipcRenderer.invoke('usb-install-apk', serial),
  exportReport: (fmt) => ipcRenderer.invoke('export-report', fmt),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  checkFirewall: () => ipcRenderer.invoke('check-firewall'),
  setupFirewall: () => ipcRenderer.invoke('setup-firewall'),
  otaPickApk: () => ipcRenderer.invoke('ota-pick-apk'),
  otaPush: (deviceId = null) => ipcRenderer.invoke('ota-push', deviceId),
  syncAllDevices: () => ipcRenderer.invoke('sync-all-devices'),
  pcProbeStart: () => ipcRenderer.invoke('pc-probe-start'),
  pcProbeStop: () => ipcRenderer.invoke('pc-probe-stop'),
  pcProbeAutoStart: (enable) => ipcRenderer.invoke('pc-probe-autostart', enable),
  myWeOpen: () => ipcRenderer.invoke('mywe-open'),
  myWeExtract: () => ipcRenderer.invoke('mywe-extract')
});
