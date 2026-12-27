import {literalMatches,type MatchOptions} from '../shared/matches'
import {t,isEnglish,dateText,itemCount} from '../shared/i18n'
import {relocated} from '../native/paths'
import { $,el,control,nameOf,read } from './ui'
import { reveal } from './motion'
import { icon } from './icons'
import type {Hit} from '../native/shared'
import type {Mark} from './marks'
import {refine} from './refine'
import {localDate} from './note-library'

type Mode='quick'|'global'|'stars'|'notes'
type Row=Hit & {directory?:boolean,mark?:Mark}
type Tab={path:string,pin:boolean}
export function library(actions:{
  restore:boolean,
  open:(path:string)=>Promise<void>, compare:(path:string)=>Promise<void>,
  locate:(term:string,nth:number,options:MatchOptions)=>void, marks:()=>Mark[], jump:(mark:Mark)=>void,
  edit:(mark:Mark)=>void, forget:(path:string)=>void, toast:(s:string)=>void,
  scopes:()=>string[],onChange:()=>void,empty:()=>void
}) {
  const bar=$('#tabs')
  const dialog=$<HTMLDialogElement>('#palette')
  const input=$<HTMLInputElement>('#palette input')
  const list=$('#hits')
  const hints=$('#hints')
  let mode:Mode='quick',right=false
  let rows:Row[]=[],selected=0,serial=0,busy=0
  let tabs:Tab[]=actions.restore ? read('tabs',[]) : []
  let stars:Row[]=read('stars',[])
  let later:string[]=read('moyue.later',[])
  const closed:{tab:Tab,index:number}[]=[]
  const filters=refine({scopes:actions.scopes,marks:actions.marks,refresh},input)
  let current='',drag=''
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
    catch {return actions.toast(t('本机存储空间不足，未能保存'))}
    later=next
    save()
    actions.onChange()
    actions.toast(remove?t('已移出稍后阅读'):t('已加入稍后阅读'))
  }
  const isStar=(p:string)=>stars.some(row=>row.path===p)
  function star(path:string,directory=false) {
    if (!path) return
    const active=isStar(path)
    stars=active ? stars.filter(row=>row.path!==path):[{path,directory},...stars]
    actions.toast(active?t('已取消收藏'):t('已加入收藏'))
    save()
    updateStars()
    actions.onChange()
    if(dialog.open) refresh()
  }
  function updateStars() {
    $('[data-action=star]').hidden=!current
    $('[data-action=star]').ariaPressed=String(isStar(current))
    $('[data-action=star]').title=isStar(current)?t('取消收藏'):t('收藏文件')
    for(const b of document.querySelectorAll<HTMLElement>('.folder-star')) b.ariaPressed=String(isStar(b.dataset.favorite!))
  }
  async function close(path:string) {
    const index=tabs.findIndex(tab=>tab.path===path)
    if (index<0) return
    const [tab]=tabs.splice(index,1)
    if(tab.path) {
      closed.unshift({tab,index})
      if(closed.length>20) closed.pop()
    }
    actions.forget(path)
    if (path===current) {
      const next=tabs[index] ?? tabs.at(-1)
      if(next) await actions.open(next.path)
      if(!next || current===path) {
        current=''
        actions.empty()
      }
    }
    paint()
  }
  async function reopen() {
    const last=closed.shift()
    if(!last) return actions.toast(t('没有刚刚关闭的标签页'))
    await actions.open(last.tab.path)
    const i=tabs.findIndex(t=>t.path===last.tab.path)
    if(current!==last.tab.path || i<0) return
    tabs.splice(i,1)
    tabs.splice(last.index,0,last.tab)
    paint()
  }
  function positionActive(old?:DOMRect) {
    const active=bar.querySelector<HTMLElement>('[aria-current]')
    if(active && !bar.hidden) {
      active.scrollIntoView({block:'nearest',inline:'nearest'})
      const line=el('i')
      active.append(line)
      const rect=active.getBoundingClientRect()
      if(old?.width) reveal(line,[{translate:old.x-rect.x+'px',scale:old.width/rect.width+' 1'},{translate:'none',scale:'1'}],320)
    }
  }
  function paint() {
    const old=bar.querySelector('.tab[aria-current]')?.getBoundingClientRect()
    bar.hidden=!tabs.length
    bar.replaceChildren()
    tabs.sort((a,b)=>Number(b.pin)-Number(a.pin))
    for(const tab of tabs) {
      const {path,pin}=tab
      const cell=el('div','','tab')
      cell.draggable=true
      cell.dataset.path=path
      cell.title=path
      if (current===path) cell.setAttribute('aria-current','page')
      const link=el('button',nameOf(path))
      link.onclick=e=>void (e.altKey ? actions.compare(path):actions.open(path))
      const pinBtn=control('Pin',pin?t('取消固定'):t('固定标签页'),()=>{tab.pin=!pin;paint()},13)
      if(pin) {
        cell.classList.add('pinned')
        pinBtn.onpointerenter=()=>pinBtn.replaceChildren(icon('PinOff',13))
        pinBtn.onpointerleave=()=>pinBtn.replaceChildren(icon('Pin',13))
      }
      cell.append(pinBtn,link,control('X',t('关闭标签页'),()=>void close(path),14))
      cell.onauxclick=e=>{if(e.button===1) void close(path)}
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
    const previous=closed.findIndex(c=>c.tab.path===path)
    if(previous>=0) closed.splice(previous,1)
    const active=[...bar.querySelectorAll<HTMLElement>('.tab')].find(tab=>tab.dataset.path===path)
    current=path
    if(active && bar.childElementCount===tabs.length) {
      if(active.hasAttribute('aria-current')) return
      const previous=bar.querySelector<HTMLElement>('[aria-current]')
      const old=previous?.getBoundingClientRect()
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
    const query=input.value.trim(),options=filters.options()
    filters.save(query)
    dialog.close()
    if((other||right) && document.body.classList.contains('focused')) document.body.classList.remove('focused')
    if((other||right) && row.path && !row.directory && !row.mark) return actions.compare(row.path)
    await actions.open(row.path)
    if(current!==row.path) return
    if(row.mark) actions.jump(row.mark)
    else if(row.nth!==undefined) actions.locate(row.term||query,row.nth,options)
  }
  function render() {
    const contentRows=document.createDocumentFragment()
    const query=input.value.trim()
    for (const [index,row] of rows.entries()) {
      const {path,directory,snippet,mark}=row
      const line=el('div','','hit')
      const button=el('button')
      const text=el('span')
      const name=nameOf(path)
      const parent=path.split('/').slice(-3,-1).join(' / ')
      const first=el('strong',mark?.note||mark?.quote||name)
      const desc=el('small')
      const content=mark ? name+'　·　'+(mark.note?mark.quote:mark.bookmark?t('书签'):t('高亮')) : snippet||parent||'/'
      const term=row.term||query
      const match=term?literalMatches(content,term,filters.options()).next().value:undefined
      if(match) desc.append(content.slice(0,match.from),el('mark',content.slice(match.from,match.to)),content.slice(match.to))
      else desc.textContent=content
      text.append(first,desc)
      const glyph=el('i')
      glyph.append(icon(directory?'Folder':mark?.bookmark?'Bookmark':mark?'Highlighter':'FileText',18))
      if(mark && !mark.bookmark) glyph.dataset.color=mark.color
      button.append(glyph,text)
      if(mark) button.append(el('time',isEnglish() && mark.updated?dateText(mark.updated):localDate(mark.updated)||t('无日期')))
      button.title=path
      button.onclick=e=>{selected=index;void go(e.altKey)}
      line.onmousemove=()=>{if(index!==selected)choose(index,false)}
      line.append(button)
      if(mark) line.append(control('Pencil',t('编辑批注'),()=>{dialog.close();actions.edit(mark)}))
      else if(mode==='stars') line.append(control('Star',t('取消收藏'),()=>star(path),16))
      else if(!right) line.append(control('Columns2',t('在右侧阅读'),()=>{selected=index;void go(true)}))
      contentRows.append(line)
    }
    if(!rows.length) {
      const empty=el('div','','no-results')
      empty.append(icon(mode==='notes'?'BookMarked':mode==='stars'?'Star':'FileSearch',28),
        el('strong',query || mode==='notes' && actions.marks().length?t('没有找到匹配内容'):mode==='global'?t('输入关键词搜索正文'):mode==='notes'?t('选中文字即可高亮或写批注'):mode==='stars'?t('点文件名旁的星标即可收藏'):t('打开一个文件夹开始阅读')))
      if(!query && mode==='quick') {const add=el('button',t('打开文件夹'));add.dataset.action='folder';add.onclick=()=>dialog.close();empty.append(add)}
      contentRows.append(empty)
    }
    list.replaceChildren(contentRows)
    list.scrollTop=0
    choose(0,false)
    $('#palette .filters span').textContent=rows.length ?
      rows.length===100 && (mode==='quick'||mode==='global')?'100+'+t(' 项'):
      isEnglish()?itemCount(rows.length,'result'):rows.length+t(' 项'):''
    if(mode==='notes') filters.noteTools(rows.map(r=>r.mark!))
    else hints.textContent=right?t('选择右侧文档　　↑ ↓  选择　　 ↵  对照'):mode==='global' && filters.options().allWords?t('同一文档需包含所有词，按空格分词，回车定位第一个词'):t('↑ ↓  选择　　 ↵  打开　　 ⌥ ↵  分栏对照')
  }
  function refresh() {
    const id=++serial
    rows=[]
    clearTimeout(busy)
    const key=input.value.trim()
    filters.showRecent()
    const local=mode==='stars'||mode==='notes'
    if(local || !key && mode==='global') window.reader.cancelSearch()
    if(local) {
      rows=mode==='stars'?stars.filter(r=>r.path.toLowerCase().includes(key.toLowerCase()))
        :filters.matching(key).map(mark=>({path:mark.path,mark}))
      render()
      return
    }
    if(!key && mode==='global') return render()
    // Avoid a second layout (blank list, then results) on every keystroke.
    // rows stays empty until this query completes, so stale hits can't be opened.
    busy=window.setTimeout(()=>{
      list.replaceChildren()
      $('#palette .filters span').textContent=t('搜索中…')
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
    input.placeholder=({quick:t('输入文件名，支持模糊匹配'),global:t('在文件夹和最近文档中搜索 Markdown 原文'),stars:t('搜索收藏的文件或文件夹'),notes:t('搜索书签、摘录和批注')})[mode]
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
  return {changePath,show,activate,star,isStar,save,reopen,toggleLater,later:()=>later,stars:()=>stars,close:()=>close(current),cycle:(by:number)=>{
    if(tabs.length>1) void actions.open(tabs[(tabs.findIndex(t=>t.path===current)+by+tabs.length)%tabs.length].path)
  }}
}
