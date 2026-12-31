import { icon, mountIcons, type Icon } from './icons'
import { appearance, prefs, style } from './appearance'
import {clearPlaces} from './places'
import type { Command, DocumentData } from '../native/shared'

export function panels(actions:{
  command:(cmd:Command)=>void, open:(path:string)=>void,
  remove:(path?:string)=>Promise<void>, file:()=>DocumentData,
  recent:()=>string[], source:()=>boolean, later:(path:string)=>boolean,changed:()=>void,beforeLayout:()=>void
}) {
  const menu = document.querySelector<HTMLElement>('#menu')!
  let active = ''
  let anchor:HTMLElement | null = null
  function close() {
    active = ''
    anchor?.classList.remove('pressed')
    if(anchor?.hasAttribute('aria-expanded')) anchor.ariaExpanded='false'
    if(menu.contains(document.activeElement))
      (anchor?.offsetWidth?anchor:document.querySelector('main'))?.focus({preventScroll:true})
    menu.hidden = true
    menu.replaceChildren()
  }
  function item(name:string, glyph:Icon, cmd:Command, shortcut='',disabled=false) {
    const button = document.createElement('button')
    button.className = 'item'
    button.disabled = disabled
    button.dataset.command=cmd
    if(active==='more') button.role='menuitem'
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
    if(type==='export' && !anchor?.offsetWidth) anchor=document.querySelector('[data-menu=more]')
    if(anchor?.hasAttribute('aria-expanded')) anchor.ariaExpanded='true'
    anchor?.classList.add('pressed')
    menu.role=type==='more'?'menu':null
    menu.className = 'floating '+type
    const doc = actions.file()
    const builtIn = !doc?.path
    if (type==='appearance') appearance(menu,actions.beforeLayout)
    if (type==='export') {
      item('导出 PDF…','FileDown','pdf','⇧⌘E')
      item('导出 HTML…','Globe','html')
      item('保存长图…','ImageDown','png')
      item('系统分享…','Share','share','',builtIn)
      item('打印…','Printer','print','⌘P')
      menu.append(document.createElement('hr'))
      item('复制原文','Copy','copyText')
    }
    if (type==='file') {
      const info = document.createElement('div')
      info.className = 'file-info'
      const title = document.createElement('strong')
      title.textContent = doc.name
      info.append(title)
      if(doc.path) {
        const path=document.createElement('bdi')
        path.textContent=doc.path
        info.append(path)
      }
      info.append(doc.encoding+'　·　'+(doc.modified?new Date(doc.modified).toLocaleString('zh-CN'):'内置指南'))
      menu.append(info)
      if (!builtIn) {
        menu.append(document.createElement('hr'))
        item(actions.later(doc.path)?'移出稍后阅读':'加入稍后阅读','ClockPlus','later','⇧⌘L')
        item('在 Finder 中显示','FolderSearch','reveal','⇧⌘R')
        item('复制文件路径','Copy','copyPath')
      }
    }
    if (type==='more') {
      item(actions.source() ? '返回阅读':'查看源码',actions.source() ? 'BookOpen':'CodeXml','source','⌘/')
      if(!builtIn && !/\.txt$/i.test(doc.path)) item('编辑文档','Pencil','edit','⌘E')
      if(!builtIn) item('用其他应用打开…','AppWindow','editor')
      item('书签与批注','BookMarked','notes','⇧⌘M')
      item('从当前段落朗读','Volume2','readAloud')
      if(!builtIn) item(actions.later(doc.path)?'移出稍后阅读':'加入稍后阅读','ClockPlus','later','⇧⌘L')
      item('分栏对照','Columns2','split','⌥⌘S')
      if(!builtIn) item('对比文档差异…','FileDiff','diff')
      if(!document.querySelector<HTMLElement>('header [data-menu=export]')?.offsetWidth) item('分享与导出…','Share','export')
      item('重新载入','RefreshCw','reload','⌘R',builtIn)
      item('在 Finder 中显示','FolderSearch','reveal','⇧⌘R',builtIn)
      menu.append(document.createElement('hr'))
      if(!builtIn) item('关闭文档','X','closeTab','⌘W')
      item('阅读主页','House','home','⇧⌘H')
      item('快速入门','BookMarked','guide')
      item('设置…','Settings','settings','⌘,')
    }
    if(type==='editor') {
      menu.innerHTML='<div class="menu-title">在编辑器打开</div>'
      item('Visual Studio Code','CodeXml','VSCode')
      item('Cursor','AppWindow','Cursor')
      item('Typora','Pencil','Typora')
      item('文本编辑','FileText','TextEdit')
    }
    if (type==='settings') {
      menu.innerHTML = '<div class="menu-title">设置</div>'
      const options = [['restore','恢复上次的标签页'],['map','长文显示缩略导航'],['previews','悬停预览文件与链接'],['gestures','触控板翻页与缩放'],['remember','记住阅读位置'],['rememberChanges','跨次复查（试用）'],['history','保留搜索记录'],['refresh','文件更改后自动刷新']] as const
      for (const [key,label] of options) {
        const row = document.createElement('label')
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = prefs[key]
        if(key==='rememberChanges') {
          box.id='remember-changes'
          box.disabled=!prefs.remember
          row.title='需要记住阅读位置。仅保存最近文档的段落特征和核对状态，不保留旧文摘录。关闭后清除对照。'
        }
        box.onchange = () => {
          prefs[key] = box.checked
          if(key==='remember') {
            const comparison=menu.querySelector<HTMLInputElement>('#remember-changes')!
            comparison.disabled=!box.checked
            if(!box.checked) comparison.checked=prefs.rememberChanges=false
          }
          style()
          if (key === 'remember' && !box.checked) clearPlaces()
          if (key === 'history' && !box.checked) localStorage.removeItem('moyue.queries')
          if (key === 'remember' || key==='rememberChanges') actions.changed()
          if (key === 'refresh' && box.checked && doc?.path) actions.command('reload')
        }
        if(key==='rememberChanges') {
          const title=document.createElement('span')
          const hint=document.createElement('small')
          hint.textContent='记录段落特征和进度，关闭即清除'
          title.append(label,hint)
          row.append(title,box)
        } else row.append(label,box)
        menu.append(row)
      }
      menu.append(document.createElement('hr'))
      item('阅读备份与恢复…','ArchiveRestore','backup')
      item('阅读样式','Settings2','appearance','⌘T')
      item('快速入门','BookOpen','guide')
    }
    if (type==='recent') {
      menu.innerHTML = '<div class="menu-title">最近打开</div>'
      const list = actions.recent()
      if (list.length) {
        const clear = document.createElement('button')
        clear.textContent = '清空记录'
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
        remove.ariaLabel = '从记录移除 '+title.textContent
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
        empty.textContent = '还没有打开过文件'
        menu.append(empty)
        item('打开文件…','FolderOpen','open','⌘O')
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
    menu.style.left = Math.min(innerWidth-menu.offsetWidth-12,Math.max(12,x))+'px'
    menu.style.top = Math.min(innerHeight-menu.offsetHeight-12,Math.max(12,y))+'px'
    if(type==='appearance')
      menu.querySelector<HTMLButtonElement>('[data-preset][aria-pressed=true]')?.focus({preventScroll:true})
    if(type==='more' || type==='editor' || type==='export')
      menu.querySelector<HTMLButtonElement>('.item:enabled')?.focus({preventScroll:true})
  }
  menu.addEventListener('keydown',e=>{
    if(!['more','editor','export'].includes(active)) return
    if(e.key==='Tab') {close();return}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return
    e.preventDefault()
    const items=[...menu.querySelectorAll<HTMLButtonElement>('.item:enabled')]
    const at=items.indexOf(document.activeElement as HTMLButtonElement)
    const index=e.key==='Home'?0:e.key==='End'?items.length-1:at+(e.key==='ArrowDown'?1:-1)
    items[(index+items.length)%items.length]?.focus()
  })
  document.addEventListener('pointerdown', e => {
    if (!menu.hidden && !menu.contains(e.target as Node) && !anchor?.contains(e.target as Node)) close()
  })
  window.addEventListener('resize',close)
  return {show,close,visible:() => !menu.hidden}
}
