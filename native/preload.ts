import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ReaderBridge } from './shared'
const reader: ReaderBridge = {
  fonts: ()=>ipcRenderer.invoke('installed-fonts'),
  search: (query,body,paths)=>ipcRenderer.invoke('search',query,body,paths),
  cancelSearch: ()=>ipcRenderer.send('cancel-search'),
  clearSearch: ()=>ipcRenderer.send('clear-search'),
  excerpt: (path,link)=>ipcRenderer.invoke('peek',path,link,undefined,true),
  peek: (path,link,base)=>ipcRenderer.invoke('peek',path,link,base),
  saveSession: paths=>ipcRenderer.send('session',paths),
  editor: app=>ipcRenderer.invoke('editor',app),
  share: ()=>ipcRenderer.send('share'),
  exportPage: (format,html)=>ipcRenderer.invoke('export-page',format,html),
  translate: (text,lang,local)=>ipcRenderer.invoke('translate',text,lang,local),
  roots: () => ipcRenderer.invoke('roots'),
  listFolder: path => ipcRenderer.invoke('list-folder',path),
  closeFolder: path => ipcRenderer.send('close-folder',path),
  watchVisible: paths => ipcRenderer.send('visible-folders',paths),
  mounted: () => ipcRenderer.send('mounted'),
  start: restore => ipcRenderer.invoke('start',restore),
  open: request => ipcRenderer.invoke('open', request),
  drop: file => ipcRenderer.invoke('open', {kind: 'drop', path: webUtils.getPathForFile(file)}),
  remove: path => ipcRenderer.invoke('remove',path),
  image: (path, src) => ipcRenderer.invoke('image',path,src),
  external: url => ipcRenderer.invoke('external',url),
  write: value => ipcRenderer.send('copy',value),
  reveal: () => ipcRenderer.send('reveal'),
  output: pdf => ipcRenderer.invoke('output',pdf),
  onAction: fn => { ipcRenderer.on('action', (_event, action) => fn(action)) }
}
contextBridge.exposeInMainWorld('reader', reader)
