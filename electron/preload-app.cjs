// Preload for our own UI windows (main + mini player).
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => {
  const h = (_e, data) => fn(data);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('tm', {
  api: (endpoint, body, acct) => ipcRenderer.invoke('ytm:api', endpoint, body, acct),
  accounts: () => ipcRenderer.invoke('ytm:accounts'),
  switchAccount: (link) => ipcRenderer.invoke('auth:switch', link),
  onAccountsChanged: on('accounts:changed'),
  cmd: (name, ...args) => ipcRenderer.invoke('ytm:cmd', name, ...args),
  authState: () => ipcRenderer.invoke('ytm:auth-state'),
  login: (o) => ipcRenderer.invoke('auth:login', o),
  logout: () => ipcRenderer.invoke('auth:logout'),
  reloadPlayer: () => ipcRenderer.invoke('ytm:reload'),
  timedLyrics: (browseId) => ipcRenderer.invoke('ytm:timedLyrics', browseId),
  audioWant: (who, on) => ipcRenderer.send('audio:want', who, on),
  onAudioFeatures: on('audio:features'),
  discordGet: () => ipcRenderer.invoke('discord:get'),
  discordSet: (p) => ipcRenderer.invoke('discord:set', p),
  onDiscordStatus: on('discord:status'),
  showPlayerWindow: () => ipcRenderer.invoke('ytm:show-debug'),
  info: () => ipcRenderer.invoke('app:info'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  onYtmEvent: on('ytm:event'),
  onAuth: on('ytm:auth'),
  // mini player
  sendPlayerState: (s) => ipcRenderer.send('player:state', s),
  onPlayerState: on('player:state'),
  miniCmd: (cmd, arg) => ipcRenderer.send('mini:cmd', cmd, arg),
  onMiniCmd: on('mini:cmd'),
  sendMiniList: (payload) => ipcRenderer.send('mini:list', payload),
  localList: () => ipcRenderer.invoke('local:list'),
  localScan: () => ipcRenderer.invoke('local:scan'),
  localAdd: () => ipcRenderer.invoke('local:add'),
  localRemove: (f) => ipcRenderer.invoke('local:remove', f),
  onLocalProgress: on('local:progress'),
  onMiniList: on('mini:list'),
  onMiniPop: on('mini:pop'),
  toggleMini: (force) => ipcRenderer.invoke('mini:toggle', force),
  setMini: (p) => ipcRenderer.invoke('mini:set', p),
  miniPrefs: () => ipcRenderer.invoke('mini:prefs'),
  onMiniPrefs: on('mini:prefs'),
  onMiniHover: on('mini:hover'),
  miniLockHover: () => {},
  badgeUnlock: () => ipcRenderer.send('badge:unlock'),
  // desktop lyrics
  toggleLyrics: (force) => ipcRenderer.invoke('lyrics:toggle', force),
  setLyrics: (p) => ipcRenderer.invoke('lyrics:set', p),
  lyricsPrefs: () => ipcRenderer.invoke('lyrics:prefs'),
  onLyricsPrefs: on('lyrics:prefs'),
  lyricsCmd: (cmd) => ipcRenderer.send('lyrics:cmd', cmd),
  lyricsBadgeClick: () => ipcRenderer.send('lbadge:click'),
  lyricsEditSize: (w, h) => ipcRenderer.send('lyrics:editsize', w, h),
  onLyricsAdapt: on('lyrics:adapt'),
  onLyricsScene: on('lyrics:scene'),
  onLyricsSpace: on('lyrics:space'),
  sleepDone: () => ipcRenderer.send('sleep:done'),
  stageSees: () => ipcRenderer.invoke('stage:sees'),
  stageOwn: (l) => ipcRenderer.send('stage:own', l),
  stageGrab: (on) => ipcRenderer.send('stage:grab', !!on),
  perms: () => ipcRenderer.invoke('perm:list'),
  askPerm: (id) => ipcRenderer.invoke('perm:ask', id),
  openScreenPrefs: () => ipcRenderer.send('lyrics:openScreenPrefs'),
  // updates
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  restartToUpdate: () => ipcRenderer.invoke('update:restart'),
  onUpdate: on('update:state'),
});
