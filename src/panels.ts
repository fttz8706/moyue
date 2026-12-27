import {t,dateText} from '../shared/i18n'
import {preferenceControls} from './preferences'
import { icon, mountIcons, type Icon } from './icons'
import { appearance, prefs, style } from './appearance'
import {clearPlaces} from './places'
import type { Command, DocumentData } from '../native/shared'

export function panels(actions:{
  command:(cmd:Command)=>void, open:(path:string)=>void,
  remove:(path?:string)=>Promise<void>, file:()=>DocumentData,
  beforeSwitch:()=>Promise<boolean>,toast:(text:string)=>void,
  recent:()=>string[], source:()=>boolean, later:(path:string)=>boolean,changed:()=>void
}) {
  const menu = document.querySelector<HTMLElement>('#menu')!
  let active = ''
  let anchor:HTMLElement | null = null
  function close() {
    menu.hidden = true
    active = ''
    anchor?.classList.remove('pressed')
    menu.replaceChildren()
  }
  function item(name:string, glyph:Icon, cmd:Command, shortcut='',disabled=false) {
    const button = document.createElement('button')
    button.className = 'item'
    button.disabled = disabled
    button.append(icon(glyph,16),name)
    if (shortcut) {
      const keys = document.createElement('span')
      keys.className = 'keys'
      keys.textContent = shortcut
      button.append(keys)
    }
    button.onclick = () => {close();actions.command(cmd)}
    menu.append(button)
  }
  function show(type:string) {
    const previous = active
    close()
    if (previous===type) return
    active = type
    anchor = type==='appearance' && document.body.classList.contains('at-home')
      ? document.querySelector<HTMLElement>('.home-top .aa')
      : document.querySelector<HTMLElement>('[data-menu="'+type+'"],[data-action="'+type+'"]')
    anchor?.classList.add('pressed')
    menu.className = 'floating '+type
    const doc = actions.file()
    const builtIn = !doc?.path
    if (type==='appearance') appearance(menu)
    if (type==='export') {
      item(t('导出 PDF…'),'FileDown','pdf','⇧⌘E')
      item(t('导出 HTML…'),'Globe','html')
      item(t('保存长图…'),'ImageDown','png')
      item(t('系统分享…'),'Share','share','',builtIn)
      item(t('打印…'),'Printer','print','⌘P')
      menu.append(document.createElement('hr'))
      item(t('复制原文'),'Copy','copyText')
    }
    if (type==='file') {
      const info = document.createElement('div')
      info.className = 'file-info'
      const title = document.createElement('strong')
      title.textContent = doc.name
      info.append(title,doc.encoding+'　·　'+(doc.modified?dateText(doc.modified,'time'):t('内置指南')))
      menu.append(info,document.createElement('hr'))
      item(t('打开文件…'),'FileText','open','⌘O')
      item(t('打开文件夹…'),'FolderOpen','folder','⌥⌘O')
      item(t('最近打开'),'History','recent','⇧⌘O')
      if (!builtIn) {
        item(actions.later(doc.path)?t('移出稍后阅读'):t('加入稍后阅读'),'ClockPlus','later','⇧⌘L')
        item(t('在 Finder 中显示'),'FolderSearch','reveal','⇧⌘R')
        item(t('复制文件路径'),'Copy','copyPath')
      }
    }
    if (type==='more') {
      item(actions.source() ? t('返回阅读'):t('查看源码'),actions.source() ? 'BookOpen':'CodeXml','source','⌘/')
      item(t('在编辑器打开…'),'Pencil','editor','',builtIn)
      item(t('书签与批注'),'BookMarked','notes','⇧⌘M')
      if(!builtIn) item(actions.later(doc.path)?t('移出稍后阅读'):t('加入稍后阅读'),'ClockPlus','later','⇧⌘L')
      item(t('分栏对照'),'Columns2','split','⌥⌘S')
      item(t('重新载入'),'RefreshCw','reload','⌘R',builtIn)
      item(t('在 Finder 中显示'),'FolderSearch','reveal','⇧⌘R',builtIn)
      menu.append(document.createElement('hr'))
      item(t('阅读主页'),'House','home','⇧⌘H')
      item(t('快速入门'),'BookMarked','guide')
      item(t('设置…'),'Settings','settings','⌘,')
    }
    if(type==='editor') {
      menu.innerHTML='<div class="menu-title">' + t('在编辑器打开') + '</div>'
      item('Visual Studio Code','CodeXml','VSCode')
      item('Cursor','AppWindow','Cursor')
      item('Typora','Pencil','Typora')
      item(t('文本编辑'),'FileText','TextEdit')
    }
    if (type==='settings') {
      menu.innerHTML = '<div class="menu-title">' + t('设置') + '</div>'
      preferenceControls(menu,actions.beforeSwitch,actions.toast,close)
      const options = [['restore',t('恢复上次的标签页')],['map',t('长文显示缩略导航')],['previews',t('悬停预览文件与链接')],['gestures',t('触控板翻页与缩放')],['remember',t('记住阅读位置')],['history',t('保留搜索记录')],['refresh',t('文件更改后自动刷新')]] as const
      for (const [key,label] of options) {
        const row = document.createElement('label')
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = prefs[key]
        box.onchange = () => {
          prefs[key] = box.checked
          style()
          if (key === 'remember' && !box.checked) clearPlaces()
          if (key === 'history' && !box.checked) localStorage.removeItem('moyue.queries')
          if (key === 'remember') actions.changed()
          if (key === 'refresh' && box.checked && doc?.path) actions.command('reload')
        }
        row.append(label,box)
        menu.append(row)
      }
      menu.append(document.createElement('hr'))
      if(!document.body.classList.contains('writing')) {
        item(t('阅读样式'),'Settings2','appearance','⌘T')
        item(t('快速入门'),'BookOpen','guide')
      }
    }
    if (type==='recent') {
      menu.innerHTML = '<div class="menu-title">' + t('最近打开') + '</div>'
      const list = actions.recent()
      if (list.length) {
        const clear = document.createElement('button')
        clear.textContent = t('清空记录')
        clear.onclick = async () => {await actions.remove();close()}
        menu.firstElementChild!.append(clear)
      }
      for (const path of list) {
        const row = document.createElement('div')
        row.className = 'recent-row'
        const button = document.createElement('button')
        const group = document.createElement('span')
        const title = document.createElement('strong')
        const subtitle = document.createElement('small')
        title.textContent = path.split('/').at(-1)!
        subtitle.textContent = path.slice(0,path.lastIndexOf('/')) || '/'
        group.append(title,subtitle)
        button.append(icon('FileText',17),group)
        button.title = path
        button.onclick = () => {close(); actions.open(path)}
        const remove = document.createElement('button')
        remove.append(icon('X',14))
        remove.ariaLabel = t('从记录移除 ')+title.textContent
        remove.onclick = async () => {
          await actions.remove(path)
          close()
          show('recent')
        }
        row.append(button,remove)
        menu.append(row)
      }
      if (!list.length) {
        const empty = document.createElement('div')
        empty.className = 'empty'
        empty.textContent = t('还没有打开过文件')
        menu.append(empty)
        item(t('打开文件…'),'FolderOpen','open','⌘O')
      }
    }
    mountIcons(menu)
    menu.hidden = false
    menu.scrollTop = 0
    const bounds = anchor?.getBoundingClientRect()
    let x = innerWidth-menu.offsetWidth-18, y = 49
    if (bounds?.width) {
      x = bounds.right-menu.offsetWidth
      y = bounds.bottom+6
      if (type === 'file') x = bounds.x
      if (type === 'recent') { x=bounds.right+6; y=bounds.y }
      if (type === 'settings') {x=16; y=bounds.y-menu.offsetHeight-8}
    }
    if(type==='settings' && document.body.classList.contains('writing')) {x=(innerWidth-menu.offsetWidth)/2;y=(innerHeight-menu.offsetHeight)/2}
    menu.style.left = Math.min(innerWidth-menu.offsetWidth-12,Math.max(12,x))+'px'
    menu.style.top = Math.min(innerHeight-menu.offsetHeight-12,Math.max(12,y))+'px'
  }
  document.addEventListener('pointerdown', e => {
    if (!menu.hidden && !menu.contains(e.target as Node) && !anchor?.contains(e.target as Node)) close()
  })
  window.addEventListener('resize',close)
  return {show,close,visible:() => !menu.hidden}
}
