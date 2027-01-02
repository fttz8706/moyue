import {relocated} from '../native/paths'
import { $,el,control,nameOf,read,contextMenu } from './ui'
import { reduced,reveal } from './motion'
import { prefs } from './appearance'
import { icon,type Icon } from './icons'
import type {Hit} from '../native/shared'
import type {Mark} from './marks'
import {refine} from './refine'
import {localDate,isFeedback,fileFolders} from './note-library'

type Mode='quick'|'global'|'stars'|'notes'
type Row=Hit & {directory?:boolean,mark?:Mark}
type Tab={path:string,pin:boolean}
export function library(actions:{
  open:(path:string)=>Promise<void>, compare:(path:string)=>Promise<void>,
  locate:(term:string,nth:number)=>void, marks:()=>Mark[], jump:(mark:Mark)=>void,
  edit:(mark:Mark)=>void, forget:(path:string)=>void, toast:(s:string)=>void,
  feedback:()=>void,missing:(m:Mark)=>boolean,leaveFocus:()=>void,
  scopes:()=>string[],onChange:()=>void,empty:()=>void,reference:()=>string
}) {
  const bar=$('#tabs')
  const menu=$('#tab-actions')
  const popup=contextMenu(bar,menu)
  const dialog=$<HTMLDialogElement>('#palette')
  const input=$<HTMLInputElement>('#palette input')
  const list=$('#hits')
  const hints=$('#hints')
  let mode:Mode='quick',right=false
  let rows:Row[]=[],selected=0,serial=0,busy=0
  let tabs:Tab[]=prefs.restore ? read('tabs',[]) : []
  let stars:Row[]=read('stars',[])
  let later:string[]=read('moyue.later',[])
  const closed:{tab:Tab,index:number}[]=[]
  const filters=refine({scopes:actions.scopes,marks:actions.marks,refresh},input)
  let current='',drag=''
  let folders=new Map<string,string>()
  let lastSession=''
  function save(){
    localStorage.setItem('tabs',JSON.stringify(tabs))
    localStorage.setItem('stars',JSON.stringify(stars))
    const paths=[...stars,...tabs,...actions.marks()].map(i=>i.path)
    const pair=localStorage.getItem('compare')||''
    const unique=[...new Set([...paths,...later,pair].filter(Boolean))]
    const open=[...tabs.map(t=>t.path),pair].filter(Boolean)
    const session=JSON.stringify([current,unique,open])
    if(session===lastSession) return
    lastSession=session
    window.reader.saveSession(unique,open)
  }
  function toggleLater(path:string) {
    if(!path) return
    const remove=later.includes(path)
    const next=remove?later.filter(p=>p!==path):[path,...later]
    try {localStorage.setItem('moyue.later',JSON.stringify(next))}
    catch {return actions.toast('本机存储空间不足，未能保存')}
    later=next
    save()
    actions.onChange()
    actions.toast(remove?'已移出稍后阅读':'已加入稍后阅读')
  }
  const isStar=(p:string)=>stars.some(row=>row.path===p)
  function star(path:string,directory=false) {
    if (!path) return
    const active=isStar(path)
    stars=active ? stars.filter(row=>row.path!==path):[{path,directory},...stars]
    actions.toast(active?'已取消收藏':'已加入收藏')
    save()
    updateStars()
    actions.onChange()
    if(dialog.open) refresh()
  }
  function updateStars() {
    $('[data-action=star]').hidden=!current
    $('[data-action=star]').ariaPressed=String(isStar(current))
    $('[data-action=star]').title=isStar(current)?'取消收藏':'收藏文件'
    for(const b of document.querySelectorAll<HTMLElement>('.folder-star')) b.ariaPressed=String(isStar(b.dataset.favorite!))
  }
  function rememberClosed(tab:Tab,index:number) {
    if(tab.path) {
      closed.unshift({tab,index})
      if(closed.length>20) closed.pop()
    }
    actions.forget(tab.path)
  }
  async function closeTabs(targets:Tab[]) {
    if(!targets.length) return
    const closing=new Set(targets)
    const active=tabs.find(tab=>tab.path===current)
    // Record removal positions from left to right, with the active tab last.
    // Reopening in reverse then restores both the reading tab and the order.
    const kept:Tab[]=[]
    for(const tab of tabs) {
      if(tab===active || !closing.has(tab)) kept.push(tab)
      else rememberClosed(tab,kept.length)
    }
    tabs=kept
    if(active && closing.has(active)) {
      const index=tabs.indexOf(active)
      tabs.splice(index,1)
      rememberClosed(active,index)
      const next=tabs[index] ?? tabs.at(-1)
      if(next) {
        await actions.open(next.path)
        if(current!==active.path) return // activate() already rebuilt the tab bar.
      }
      current=''
      actions.empty()
    }
    paint()
  }
  async function reopen() {
    const last=closed.shift()
    if(!last) return actions.toast('没有刚刚关闭的标签页')
    await actions.open(last.tab.path)
    const i=tabs.findIndex(t=>t.path===last.tab.path)
    if(current!==last.tab.path || i<0) return
    tabs.splice(i,1)
    tabs.splice(last.index,0,last.tab)
    paint()
  }
  function positionActive(old?:DOMRect) {
    const folder=folders.get(current)
    filename.ariaLabel=folder?folder+' / '+nameOf(current):null
    const active=bar.querySelector<HTMLElement>('[aria-current]')
    if(active && !bar.hidden) {
      const line=el('i')
      active.append(line)
      // Apply the tab and its underline in the same layout pass. The
      // animation is the only consumer of the old and new rectangles.
      active.scrollIntoView({block:'nearest',inline:'nearest'})
      if(old?.width) {
        const rect=active.getBoundingClientRect()
        if(rect.width) reveal(line,[{translate:old.x-rect.x+'px',scale:old.width/rect.width+' 1'},{translate:'none',scale:'1'}],320)
      }
    }
  }
  // A split, sidebar, or window resize can push the active filename outside
  // the scrollport without actually changing tabs.
  new ResizeObserver(()=>{
    if(bar.clientWidth && !bar.hidden)
      bar.querySelector('.tab[aria-current]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }).observe(bar)
  function tabMenu(e:MouseEvent,tab:Tab,link:HTMLButtonElement) {
    e.preventDefault()
    const index=tabs.indexOf(tab)
    if(index<0) return
    popup.dismiss()
    menu.replaceChildren()
    function item(label:string,glyph:Icon,run:()=>void,disabled=false) {
      const button=el('button')
      button.role='menuitem'
      button.disabled=disabled
      button.append(icon(glyph,15),label)
      button.onclick=()=>{popup.dismiss();run()}
      menu.append(button)
    }
    item('关闭当前标签页','X',()=>closeTabs([tab]))
    item('关闭其他标签页','CopyX',()=>closeTabs(tabs.filter(t=>t!==tab)),tabs.length===1)
    item('关闭左侧标签页','PanelLeftClose',()=>closeTabs(tabs.slice(0,index)),index===0)
    item('关闭右侧标签页','PanelRightClose',()=>closeTabs(tabs.slice(index+1)),index===tabs.length-1)
    item('关闭所有标签页','ListX',()=>closeTabs(tabs))
    menu.append(el('hr'))
    item(tab.pin?'取消固定':'固定标签页',tab.pin?'PinOff':'Pin',()=>togglePin(tab))
    item('重新打开关闭的标签页','History',reopen,!closed.length)
    menu.onbeforetoggle=event=>{
      const open=event.newState==='open'
      link.ariaExpanded=String(open)
      if(open) return
      // A manual popover does not return keyboard focus on Escape. Drop
      // the actions and opener before a tab command can replace the bar.
      const focused=menu.contains(document.activeElement)
      menu.onbeforetoggle=null
      menu.replaceChildren()
      if(focused) link.focus({preventScroll:true})
    }
    link.focus({preventScroll:true})
    popup.show(e)
    menu.querySelector('button')!.focus({preventScroll:true})
  }
  menu.onkeydown=e=>{
    if(e.key==='Tab') return popup.dismiss()
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return
    e.preventDefault()
    const items=[...menu.querySelectorAll<HTMLButtonElement>('button:enabled')]
    const i=items.indexOf(document.activeElement as HTMLButtonElement)
    const next=e.key==='Home'?0:e.key==='End'?items.length-1:i+(e.key==='ArrowUp'?-1:1)
    items[(next+items.length)%items.length].focus()
  }
  const filename=$<HTMLButtonElement>('#filename')
  filename.oncontextmenu=e=>{
    const active=tabs.find(t=>t.path===current)
    if(active) tabMenu(e,active,filename)
  }
  function togglePin(tab:Tab) {
    tab.pin=!tab.pin
    paint()
  }
  function caption(button:HTMLElement,path:string) {
    const name=nameOf(path),folder=folders.get(path)
    button.classList.toggle('qualified',!!folder)
    button.ariaLabel=folder?folder+' / '+name:null
    if(folder) button.replaceChildren(el('span',name),el('small',folder))
    else button.textContent=name
  }
  function paint() {
    popup.dismiss()
    const old=reduced.matches?undefined:bar.querySelector('.tab[aria-current]')?.getBoundingClientRect()
    const pair=actions.reference()
    bar.hidden=tabs.length<2 && !pair
    bar.replaceChildren()
    tabs.sort((a,b)=>Number(b.pin)-Number(a.pin))
    folders=fileFolders([...tabs.map(t=>t.path),pair].filter(Boolean))
    if(pair) {
      const name=$('#compare-name')
      name.title=pair
      caption(name,pair)
    }
    for(const tab of tabs) {
      const {path,pin}=tab
      const cell=el('div','','tab')
      cell.draggable=true
      cell.dataset.path=path
      cell.title=path
      if (current===path) cell.setAttribute('aria-current','page')
      const link=el('button')
      caption(link,path)
      link.ariaHasPopup='menu'
      cell.oncontextmenu=e=>tabMenu(e,tab,link)
      link.onclick=e=>void (e.altKey ? actions.compare(path):actions.open(path))
      const pinBtn=control('Pin',pin?'取消固定':'固定标签页',()=>togglePin(tab),13)
      if(pin) {
        cell.classList.add('pinned')
        pinBtn.onpointerenter=()=>pinBtn.replaceChildren(icon('PinOff',13))
        pinBtn.onpointerleave=()=>pinBtn.replaceChildren(icon('Pin',13))
      }
      const close=control('X','关闭标签页',()=>void closeTabs([tab]),14)
      if(link.ariaLabel) {
        pinBtn.ariaLabel=pinBtn.title+'，'+link.ariaLabel
        close.ariaLabel=close.title+'，'+link.ariaLabel
      }
      cell.append(pinBtn,link,close)
      cell.onauxclick=e=>{if(e.button===1) void closeTabs([tab])}
      cell.ondragstart=e=>{drag=path;e.dataTransfer!.setData('application/x-moyue-tab',path)}
      cell.ondragover=e=>{if(drag && drag!==path){e.preventDefault();cell.classList.add('target')}}
      cell.ondragleave=()=>cell.classList.remove('target')
      cell.ondragend=()=>{drag='';bar.querySelectorAll('.target').forEach(n=>n.classList.remove('target'))}
      cell.ondrop=e=>{
        if(!drag) return
        e.preventDefault();e.stopPropagation()
        const index=tabs.findIndex(t=>t.path===drag)
        const to=tabs.indexOf(tab)
        if(index>=0) tabs.splice(to,0,...tabs.splice(index,1))
        drag=''
        paint()
      }
      bar.append(cell)
    }
    positionActive(old)
    updateStars()
    save()
  }
  function activate(path:string) {
    popup.dismiss()
    const previous=closed.findIndex(c=>c.tab.path===path)
    if(previous>=0) closed.splice(previous,1)
    const active=[...bar.querySelectorAll<HTMLElement>('.tab')].find(tab=>tab.dataset.path===path)
    current=path
    if(active && bar.childElementCount===tabs.length) {
      if(active.hasAttribute('aria-current')) return
      const previous=bar.querySelector<HTMLElement>('[aria-current]')
      const old=reduced.matches?undefined:previous?.getBoundingClientRect()
      previous?.removeAttribute('aria-current')
      previous?.querySelector('i')?.remove()
      active.setAttribute('aria-current','page')
      positionActive(old)
      updateStars()
      save()
      return
    }
    if(path && !tabs.some(t=>t.path===path)) tabs.push({path,pin:false})
    if(!path && tabs.length) {
      if(!tabs.some(t=>!t.path)) tabs.push({path:'',pin:false})
    }
    paint()
  }
  function choose(index:number,scroll=true) {
    if(!rows.length) return
    selected=(index+rows.length)%rows.length
    list.querySelector('[aria-current]')?.removeAttribute('aria-current')
    const row=list.children[selected]
    if(!row) return
    row.setAttribute('aria-current','true')
    if(scroll) row.scrollIntoView({block:'nearest'})
  }
  async function go(other=false) {
    const row=rows[selected]
    if(!row) return
    const query=input.value.trim()
    filters.save(query)
    dialog.close()
    if(other||right) actions.leaveFocus()
    if((other||right) && row.path && !row.directory && !row.mark) return actions.compare(row.path)
    await actions.open(row.path)
    if(current!==row.path) return
    if(row.mark) actions.jump(row.mark)
    else if(row.nth!==undefined) actions.locate(row.term||query,row.nth)
  }
  function render() {
    const contentRows=document.createDocumentFragment()
    const query=input.value.trim().toLowerCase()
    for (const [index,row] of rows.entries()) {
      const {path,directory,snippet,mark}=row
      const line=el('div','','hit')
      const button=el('button')
      const text=el('span')
      const name=nameOf(path)
      const parent=path.split('/').slice(-3,-1).join(' / ')
      const first=el('strong',mark?.note||mark?.quote||name)
      const desc=el('small')
      const content=mark ? (actions.missing(mark)?'原句待确认 · ':isFeedback(mark)?'反馈 · ':'')+name+'　·　'+(mark.note?mark.quote:mark.bookmark?'书签':'高亮') : snippet||parent||'/'
      const term=row.term||query
      const offset=term ? content.toLowerCase().indexOf(term) : -1
      if(offset>=0) desc.append(content.slice(0,offset),el('mark',content.slice(offset,offset+term.length)),content.slice(offset+term.length))
      else desc.textContent=content
      text.append(first,desc)
      const glyph=el('i')
      glyph.append(icon(directory?'Folder':mark?.bookmark?'Bookmark':mark?'Highlighter':'FileText',18))
      if(mark && !mark.bookmark) glyph.dataset.color=mark.color
      button.append(glyph,text)
      if(mark) button.append(el('time',localDate(mark.updated)||'无日期'))
      button.title=path
      button.onclick=e=>{selected=index;void go(e.altKey)}
      line.onmousemove=()=>{if(index!==selected)choose(index,false)}
      line.append(button)
      if(mark) line.append(control('Pencil','编辑批注',()=>{dialog.close();actions.edit(mark)}))
      else if(mode==='stars') line.append(control('Star','取消收藏',()=>star(path),16))
      else if(!right) line.append(control('Columns2','在右侧阅读',()=>{selected=index;void go(true)}))
      contentRows.append(line)
    }
    if(!rows.length) {
      const empty=el('div','','no-results')
      empty.append(icon(mode==='notes'?'BookMarked':mode==='stars'?'Star':'FileSearch',28),
        el('strong',query || mode==='notes' && actions.marks().length?'没有找到匹配内容':mode==='global'?'输入关键词搜索正文':mode==='notes'?'选中文字即可高亮或写批注':mode==='stars'?'点文件名旁的星标即可收藏':'打开一个文件夹开始阅读'))
      if(!query && mode==='quick') {const add=el('button','打开文件夹');add.dataset.action='folder';add.onclick=()=>dialog.close();empty.append(add)}
      contentRows.append(empty)
    }
    list.replaceChildren(contentRows)
    list.scrollTop=0
    choose(0,false)
    $('#palette .filters span').textContent=rows.length ? rows.length+(rows.length===100 && (mode==='quick'||mode==='global')?'+':'')+' 项':''
    if(mode==='notes') {
      filters.noteTools(rows.map(r=>r.mark!))
      const here=current && !document.body.classList.contains('at-home') && !$('[data-menu=more]').classList.contains('code-mode')
      const count=here?actions.marks().filter(m=>m.path===current && isFeedback(m)).length:0
      const feedback=el('button',count?'本篇 · '+count+' 条反馈':'核对反馈')
      feedback.id='open-feedback'
      feedback.title='逐篇核对明确加入反馈的批注'
      feedback.onclick=()=>{dialog.close();actions.feedback()}
      hints.append(feedback)
    }
    else hints.textContent=right?'选择右侧文档　　↑ ↓  选择　　 ↵  对照':mode==='global' && filters.options().allWords?'同一文档需包含所有词，按空格分词，回车定位第一个词':'↑ ↓  选择　　 ↵  打开　　 ⌥ ↵  分栏对照'
  }
  function refresh() {
    const id=++serial
    rows=[]
    clearTimeout(busy)
    const key=input.value.trim().toLowerCase()
    filters.showRecent()
    const local=mode==='stars'||mode==='notes'
    if(local || !key && mode==='global') window.reader.cancelSearch()
    if(local) {
      rows=mode==='stars'?stars.filter(r=>r.path.toLowerCase().includes(key))
        :filters.matching(key).map(mark=>({path:mark.path,mark}))
      render()
      return
    }
    if(!key && mode==='global') return render()
    // Avoid a second layout (blank list, then results) on every keystroke.
    // rows stays empty until this query completes, so stale hits can't be opened.
    busy=window.setTimeout(()=>{
      list.replaceChildren()
      $('#palette .filters span').textContent='搜索中…'
    },80)
    const paths=[...tabs,...stars.filter(s=>!s.directory)].map(t=>t.path)
    void window.reader.search(key,mode==='global',paths,filters.options()).then(result=>{
      if(id!==serial) return
      clearTimeout(busy)
      rows=result
      render()
    })
  }
  function set(m:Mode,initial=false) {
    list.replaceChildren()
    $('#palette .filters span').textContent=''
    mode=m
    dialog.dataset.view=m
    filters.show(m,initial)
    hints.replaceChildren()
    input.placeholder=({quick:'输入文件名，支持模糊匹配',global:'在文件夹和最近文档中搜索正文',stars:'搜索收藏的文件或文件夹',notes:'搜索书签、摘录和批注'})[mode]
    for(const b of dialog.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      b.ariaPressed=String(b.dataset.mode===mode)
      b.hidden=right && ['stars','notes'].includes(b.dataset.mode!)
      b.onclick=()=>set(b.dataset.mode as Mode)
    }
    input.focus()
    refresh()
  }
  input.addEventListener('compositionstart',()=>{
    serial++
    rows=[]
    clearTimeout(busy)
    window.reader.cancelSearch()
  })
  input.oninput=e=>{if(!(e as InputEvent).isComposing) refresh()}
  input.addEventListener('compositionend',refresh)
  dialog.onkeydown=e=>{
    if(e.isComposing || (e.target as Element).closest('select,input[type=date]')) return
    if(e.key==='ArrowDown'||e.key==='ArrowUp') {e.preventDefault();choose(selected+(e.key==='ArrowUp'?-1:1))}
    if(e.key==='Enter' && e.target===input) {e.preventDefault();void go(e.altKey)}
    if(e.key==='Tab' && (e.ctrlKey||e.metaKey)) {e.preventDefault();set(mode==='quick'?'global':'quick')}
  }
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
  $('#close-palette').onclick=()=>dialog.close()
  dialog.onclose=()=>{if(!dialog.open){serial++;clearTimeout(busy);window.reader.cancelSearch()}}
  function show(m:Mode,split=false) {
    right=split
    input.value=''
    dialog.showModal()
    set(m,true)
  }
  function changePath(path:string,next:string) {
    const index=tabs.findIndex(t=>t.path===path)
    const move=relocated(path,next)
    const replace=<T extends {path:string}>(items:T[])=>items
      .filter(item=>item.path!==path || next)
      .map(item=>({...item,path:move(item.path)}))
    tabs=replace(tabs)
    stars=replace(stars)
    later=later.map(move).filter(Boolean)
    localStorage.setItem('moyue.later',JSON.stringify(later))
    for(let i=closed.length-1;i>=0;i--) {
      const tab=closed[i].tab
      tab.path=move(tab.path)
      if(!tab.path) closed.splice(i,1)
    }
    current=move(current)
    actions.forget(path)
    paint()
    if(dialog.open) {filters.show(mode);refresh()}
    return tabs[index]?.path??tabs.at(-1)?.path??''
  }
  return {changePath,show,activate,star,isStar,save,referenceChanged:paint,reopen,toggleLater,later:()=>later,stars:()=>stars,close:()=>closeTabs(tabs.filter(t=>t.path===current)),cycle:(by:number)=>{
    if(tabs.length>1) void actions.open(tabs[(tabs.findIndex(t=>t.path===current)+by+tabs.length)%tabs.length].path)
  }}
}
