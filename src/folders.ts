import {markdownStem,type DirectoryResult,type FolderEntry} from '../native/shared'
import {relocated} from '../native/paths'
import {fileActions,updateOrder,manualOrder,type FileChanged} from './file-actions'
import {icon} from './icons'
import {rowWindow} from './row-window'
import {reveal} from './motion'
import {quickLook} from './quick-look'
import {arranged,folderOptions} from './folder-options'
import {control,el} from './ui'

type Group = {root:string, expanded:Set<string>}
type Line = {group:Group,entry:FolderEntry,depth:number,hint?:string}

function sameListing(a:DirectoryResult|undefined,b:DirectoryResult) {
  if(!a) return false
  if('error' in a || 'error' in b) return 'error' in a && 'error' in b && a.error===b.error
  return a.entries.length===b.entries.length && a.entries.every((v,i)=>
    v.name===b.entries[i].name && v.directory===b.entries[i].directory &&
    v.modified===b.entries[i].modified && v.size===b.entries[i].size)
}

const storageKey = 'openFolders'
const fileName = (path:string) => path.split('/').at(-1) || '/'

export function folderPanel(openDocument:(path:string,compare?:boolean)=>Promise<void>,star:(path:string)=>void,isStar:(path:string)=>boolean,create:(folder:string)=>void,onFile:FileChanged,edit:(path:string)=>void) {
  const panel = document.querySelector<HTMLElement>('#folder-panel')!
  const tree = document.querySelector<HTMLElement>('#folders')!
  const adjacent = document.querySelector<HTMLElement>('#adjacent')!
  const fold = document.querySelector<HTMLButtonElement>('#fold-folders')!
  const refresh = document.querySelector<HTMLButtonElement>('#refresh-folders')!
  const groups = new Map<string,Group>()
  const listings = new Map<string,DirectoryResult>()
  const ordered = new Map<string,FolderEntry[]>()
  const pending = new Map<string,Promise<void>>()
  let visible = new Set<string>()
  let watched = new Set<string>(),readingFolder=''
  let current = '',drag='',expand='',created=''
  let counts=new Map<string,number>(),generation=0,scheduled=0
  const preview=quickLook(openDocument)
  const details=(sort:string)=>sort==='size' || sort==='modified'
  const {options,status,manual}=folderOptions(previous=>{
    if(previous.sort!==options.sort || previous.descending!==options.descending) {
      ordered.clear()
      if(!details(previous.sort) && details(options.sort))
        for(const path of watched) void read(path)
      if(!details(options.sort)) {
        // Invalidate metadata requests still in progress when switching back.
        for(const path of pending.keys()) if(watched.has(path)) void read(path)
      }
    }
    if((previous.counts || previous.hideEmpty)!==(options.counts || options.hideEmpty)) recount()
    draw()
  })

  function recount(delay=0) {
    clearTimeout(scheduled)
    const id=++generation
    if(!groups.size || !options.counts && !options.hideEmpty) {
      if(counts.size || scheduled) void window.reader.folderCounts(false)
      scheduled=0
      counts.clear()
      status(false)
      return
    }
    scheduled=window.setTimeout(async()=>{
      const result=await window.reader.folderCounts(true)
      if(id!==generation || !result) return
      counts=new Map(result.counts)
      status(result.partial)
      draw()
    },delay)
  }

  function list(path:string) {
    let values=ordered.get(path)
    if(!values) {
      const result=listings.get(path)
      if(!result || !('entries' in result)) return []
      values=arranged(result.entries,options,options.sort==='manual'?manualOrder(path):[])
      ordered.set(path,values)
    }
    return values
  }
  fileActions(tree,path=>list(path).filter(e=>!e.directory).map(e=>e.name),path=>{
    ordered.delete(path)
    manual()
  },async(path,next,recent)=>{
    const folder=path.slice(0,path.lastIndexOf('/'))||'/'
    if(watched.has(folder)) void read(folder)
    await onFile(path,next,recent)
  },edit,create)
  function previewFile(group:Group,path:string) {
    const siblings=list(path.slice(0,path.lastIndexOf('/'))||'/').filter(e=>!e.directory).map(e=>e.path)
    preview(siblings,path,target=>{
      const index=rows.findIndex(row=>row.group===group && row.entry.path===target)
      focusRow(index>=0?index:rows.findIndex(row=>row.group===group))
    })
  }

  const rows:Line[]=[]
  const viewport=rowWindow(tree,index=>node(rows[index]),{
    key:i=>rows[i].entry.directory ? undefined : rows[i].group.root+'\0'+rows[i].entry.path+
      (!details(options.sort)?'':'\0'+rows[i].entry.modified+'/'+rows[i].entry.size)
  })
  function focusRow(index:number) {
    viewport.reveal(index)?.querySelector<HTMLButtonElement>('[data-path]')?.focus({preventScroll:true})
  }

  const confirmation=document.querySelector<HTMLDialogElement>('#close-root')!
  const confirm=confirmation.querySelector<HTMLButtonElement>('#remove-root')!
  const cancel=confirmation.querySelector<HTMLButtonElement>('#keep-root')!
  cancel.onclick=()=>confirmation.close()
  confirmation.onclick=event=>{
    if(event.target!==confirmation) return
    const rect=confirmation.getBoundingClientRect()
    if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)
      confirmation.close()
  }
  function askToClose(group:Group) {
    if(confirmation.open) return
    const path=group.root
    const label=confirmation.querySelector('bdi')!
    label.textContent=fileName(path)
    label.title=path
    confirm.onclick=()=>{
      confirmation.close()
      // A watcher can redraw the tree while the dialog is open. Match the original group.
      if(groups.get(path)!==group) return
      const index=[...groups.keys()].indexOf(path)
      window.reader.closeFolder(path)
      groups.delete(path)
      recount()
      save()
      draw()
      const remaining=[...groups.values()]
      const target=remaining[index]||remaining[index-1]
      if(target) focusRow(rows.findIndex(r=>r.group===target))
      else document.querySelector<HTMLButtonElement>('[data-action=folder]')?.focus({preventScroll:true})
    }
    confirmation.showModal()
  }

  function save() {
    const state = [...groups.values()].map(g=>[g.root,[...g.expanded]])
    localStorage.setItem(storageKey,JSON.stringify(Object.fromEntries(state)))
  }

  function read(path:string) {
    const job = window.reader.listFolder(path,details(options.sort)).then(result=>{
      if (pending.get(path) !== job) return
      pending.delete(path)
      if (!watched.has(path)) {
        window.reader.watchVisible([...watched])
        return
      }
      const before = listings.get(path)
      listings.set(path,result)
      if (!sameListing(before,result)) {ordered.delete(path);draw()}
    })
    pending.set(path,job)
    return job
  }

  let previous:FolderEntry|undefined,following:FolderEntry|undefined
  function neighbors() {
    const entries=readingFolder?list(readingFolder):[]
    const i=entries.findIndex(entry=>!entry.directory && entry.path===current)
    // arranged() puts directories before all documents, in every sort mode.
    const before=i>0 && !entries[i-1].directory?entries[i-1]:undefined
    const after=i<0?undefined:entries[i+1]
    if(previous===before && following===after) return
    previous=before
    following=after
    adjacent.replaceChildren()
    for(const entry of [before,after]) {
      if(!entry) continue
      const back=entry===before,label=back?'上一篇':'下一篇'
      const button=el('button')
      button.dataset.path=entry.path
      button.dataset.direction=back?'previous':'next'
      button.ariaLabel=label+'，'+entry.name
      button.title=entry.name
      const caption=el('span')
      caption.append(el('small',label),el('bdi',entry.name))
      button.append(icon(back?'ChevronLeft':'ChevronRight',16),caption)
      button.onclick=()=>void openDocument(entry.path)
      adjacent.append(button)
    }
  }

  // A collapsed tree still owns the current document. Keep only its immediate
  // folder up to date alongside the expanded branches, without expanding them.
  function watch(redraw=false) {
    const folder=current && [...groups.keys()].some(r=>current.startsWith(r==='/'?'/':r+'/'))
      ? current.slice(0,current.lastIndexOf('/'))||'/':''
    if(redraw || folder!==readingFolder) {
      readingFolder=folder
      watched=new Set(visible)
      if(folder) watched.add(folder)
      window.reader.watchVisible([...watched])
      for(const path of listings.keys()) if(!watched.has(path)) {listings.delete(path);ordered.delete(path)}
      for(const path of watched) if(!listings.has(path) && !pending.has(path)) void read(path)
    }
    neighbors()
  }
  function markCurrent(path:string) {
    if(created!==path) created=''
    current = path
    watch()
    viewport.reveal(rows.findIndex(r=>!r.entry.directory && r.entry.path===path))
    for (const row of tree.querySelectorAll<HTMLButtonElement>('.tree-file')) {
      if (row.dataset.path === path) row.setAttribute('aria-current','page')
      else row.removeAttribute('aria-current')
    }
  }

  // After Save As or creating a document, reveal only the containing branch.
  // Each directory is still read lazily as the parent listing arrives.
  function showCreated(path:string) {
    const root=[...groups.keys()].filter(r=>path.startsWith(r==='/'?'/':r+'/'))
      .sort((a,b)=>b.length-a.length)[0]
    if(!root) return
    const group=groups.get(root)!
    const folder=path.slice(0,path.lastIndexOf('/'))||'/'
    let parent=folder
    while(parent!==root && parent!=='/') {
      group.expanded.add(parent)
      parent=parent.slice(0,parent.lastIndexOf('/'))||'/'
    }
    group.expanded.add(root)
    created=path
    save()
    draw()
    if(visible.has(folder) && !pending.has(folder)) void read(folder)
    if(options.hideEmpty || options.counts) recount(100)
  }

  function node({group,entry,depth,hint}:Line) {
    if(hint) {
      const row=document.createElement('div')
      row.className='tree-hint'
      row.textContent=hint
      row.style.setProperty('--level',String(Math.min(depth,7)))
      return row
    }
    const {path,name,directory} = entry
    const root = depth === 0
    const open = directory && group.expanded.has(path)
    const row = document.createElement('div')
    row.className = 'tree-row' + (root ? ' tree-root':'')
    row.style.setProperty('--level', String(Math.min(depth,7)))
    const button = document.createElement('button')
    button.className = directory ? 'tree-folder' : 'tree-file'
    button.dataset.path = path
    button.dataset.root = group.root
    button.title = path
    const label = document.createElement('span')
    label.textContent = directory ? name : markdownStem(name)
    if (directory) {
      button.ariaExpanded = String(open)
      button.append(icon('ChevronRight',13),icon(open?'FolderOpen':'Folder',16))
      button.onclick = () => {
        if (open) group.expanded.delete(path)
        else {group.expanded.add(path);expand=path}
        save()
        draw()
      }
    } else {
      if (path===current) button.setAttribute('aria-current','page')
      button.draggable=true
      button.append(icon('FileText',15))
      if(details(options.sort) && entry.size!==undefined && entry.modified!==undefined)
        button.title+='\n'+entry.size.toLocaleString()+' 字节 · '+new Date(entry.modified).toLocaleString('zh-CN')
      button.onclick = async event => {
        await openDocument(path,event.altKey)
        if (event.detail===0 && button.isConnected) button.focus({preventScroll:true})
      }
    }
    button.append(label)
    if(directory && options.counts) {
      const count=counts.get(path)
      const total=el('small',count===undefined?'…':String(count),'tree-count')
      total.title=count===undefined?'正在统计或目录不可用':'含子目录共 '+count+' 篇 Markdown 文档'
      button.append(total)
    }
    row.append(button)
    if(!directory) {
      const eye=control('Eye','快速预览  空格',()=>previewFile(group,path),14)
      eye.className='peek-file'
      eye.tabIndex=-1
      row.append(eye)
    }
    if (root) {
      const close = document.createElement('button')
      close.className = 'close-folder'
      close.title = '关闭文件夹…'
      close.ariaLabel = '移除文件夹 '+name
      close.append(icon('X',14))
      close.onclick = () => askToClose(group)
      const favorite=document.createElement('button')
      favorite.className='folder-star'
      favorite.dataset.favorite=path
      favorite.title='收藏文件夹'
      favorite.ariaLabel='收藏文件夹 '+name
      favorite.ariaPressed=String(isStar(path))
      favorite.append(icon('Star',13))
      favorite.onclick=()=>star(path)
      row.append(favorite,close)
      row.draggable=true
      row.ondragstart=e=>{drag=path;e.dataTransfer!.setData('application/x-moyue-root',path)}
      row.ondragover=e=>{if(drag && path!==drag){e.preventDefault();row.classList.add('target')}}
      row.ondragleave=()=>row.classList.remove('target')
      row.ondragend=()=>{drag='';row.classList.remove('target')}
      row.ondrop=e=>{
        if(!drag) return
        e.preventDefault();e.stopPropagation()
        const order=[...groups.keys()]
        const to=order.indexOf(path)
        order.splice(to,0,...order.splice(order.indexOf(drag),1))
        for(const p of order){const g=groups.get(p)!;groups.delete(p);groups.set(p,g)}
        drag=''
        save();draw()
      }
    }
    return row
  }

  function collect(group:Group,entry:FolderEntry,depth:number) {
    rows.push({group,entry,depth})
    if(!entry.directory || !group.expanded.has(entry.path)) return
    visible.add(entry.path)
    const result=listings.get(entry.path)
    const start=rows.length
    if(result && 'entries' in result) {
      for(const child of list(entry.path)) {
        if(child.directory && options.hideEmpty && counts.get(child.path)===0) continue
        collect(group,child,depth+1)
      }
    }
    if(start===rows.length) {
      const hint=!result?'正在读取…':'error' in result?result.error:'没有 Markdown 文件'
      rows.push({group,entry,depth:depth+1,hint})
    }
  }

  function draw() {
    const focused = document.activeElement as HTMLElement | null
    rows.length=0
    visible = new Set()
    for (const group of groups.values()) {
      const path = group.root
      collect(group,{path,name:fileName(path),directory:true},0)
    }
    panel.hidden = groups.size === 0
    viewport.reset(rows.length)
    if(created) {
      const row=rows.findIndex(r=>!r.entry.directory && r.entry.path===created)
      if(row>=0) {viewport.reveal(row);created=''}
    }
    if(expand && listings.has(expand)) {
      const children=[...tree.querySelectorAll<HTMLElement>('.tree-row')].filter(n=>n.querySelector<HTMLElement>('button')?.dataset.path?.startsWith(expand+'/'))
      for(const row of children.slice(0,18)) reveal(row,[{translate:'0 -7px',opacity:0},{translate:'0 1px',opacity:1,offset:.7},{translate:'none'}],265)
      expand=''
    }
    if (focused?.dataset.root) {
      const same = [...tree.querySelectorAll<HTMLButtonElement>('[data-path]')].find(el =>
        el.dataset.root === focused.dataset.root && el.dataset.path === focused.dataset.path)
      same?.focus({preventScroll:true})
    }
    const anyOpen = visible.size > 0
    fold.title = anyOpen ? '折叠所有文件夹':'展开所有根文件夹'
    fold.ariaLabel = fold.title
    fold.replaceChildren(icon(anyOpen?'ChevronsDownUp':'ChevronsUpDown',16))
    watch(true)
  }

  tree.onkeydown = event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-path]')
    if(button?.classList.contains('tree-file') && event.key===' ' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.stopPropagation()
      event.preventDefault()
      const group=groups.get(button.dataset.root!)
      if(group && !event.repeat) previewFile(group,button.dataset.path!)
      return
    }
    if (!button || event.altKey || event.ctrlKey || event.metaKey ||
      !['Home','End','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return
    event.stopPropagation()
    event.preventDefault()
    const index=Number(button.parentElement!.dataset.index)
    const item=rows[index]
    const move=(by:number)=>{
      let i=index+by
      while(rows[i]?.hint) i+=by
      focusRow(i)
    }
    switch(event.key) {
      case 'Home': focusRow(0); break
      case 'End': focusRow(rows.findLastIndex(row=>!row.hint)); break
      case 'ArrowDown': move(1); break
      case 'ArrowUp': move(-1); break
      case 'ArrowRight':
        if (button.ariaExpanded==='false') button.click()
        else if (rows[index+1]?.depth>item.depth && !rows[index+1].hint) focusRow(index+1)
        break
      case 'ArrowLeft':
        if (button.ariaExpanded==='true') button.click()
        else if (item.depth) {
          for(let i=index-1;i>=0;i--) {
            if(rows[i].depth<item.depth) {focusRow(i);break}
          }
        }
        break
    }
  }
  fold.onclick = () => {
    const close = visible.size>0
    for (const g of groups.values()) {
      if (close) g.expanded.delete(g.root)
      else g.expanded.add(g.root)
    }
    save()
    draw()
  }
  refresh.onclick = async () => {
    window.reader.clearSearch()
    recount()
    reveal(refresh.firstElementChild!,[{rotate:'0deg'},{rotate:'360deg'}],390)
    await Promise.all([...watched].map(read))
  }
  function add(paths:string[]) {
    for (const root of paths) {
      const group = groups.get(root) ?? {root,expanded:new Set<string>()}
      group.expanded.add(root)
      groups.set(root,group)
      if (visible.has(root)) void read(root)
    }
    save()
    recount()
    draw()
    const row=viewport.reveal(rows.findIndex(row=>row.depth===0 && row.entry.path===paths[0]))
    if (row) reveal(row,[{backgroundColor:'var(--selected)'},{backgroundColor:'transparent'}],560)
  }
  async function restore() {
    const paths = await window.reader.roots()
    let saved:Record<string,string[]> = {}
    try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') ?? {} } catch { /* Use defaults. */ }
    const order=Object.keys(saved)
    for (const root of [...new Set([...order.filter(p=>paths.includes(p)),...paths])]) {
      const expanded = new Set(Array.isArray(saved[root]) ? saved[root] : [root])
      groups.set(root,{root,expanded})
    }
    recount()
    draw()
  }
  function rename(path:string,next:string) {
    const move=relocated(path,next)
    updateOrder(path,next)
    const previous=[...groups.values()]
    groups.clear()
    for(const group of previous) {
      group.root=move(group.root)
      group.expanded=new Set([...group.expanded].map(move))
      groups.set(group.root,group)
    }
    current=move(current)
    created=move(created)
    const parent=path.slice(0,path.lastIndexOf('/'))||'/'
    for(const dir of watched) if(dir===parent || move(dir)!==dir) {
      pending.delete(dir)
      listings.delete(dir)
      ordered.delete(dir)
    }
    save()
    recount()
    draw()
  }
  function changed(path:string,structure:boolean) {
    // A content-only edit cannot change the count or the natural name order.
    if(watched.has(path) && (structure || details(options.sort))) void read(path)
    if(structure && (options.hideEmpty || options.counts)) recount(120)
  }
  function scopes() {
    return [...new Set(rows.filter(r=>!r.hint && r.entry.directory).map(r=>r.entry.path))]
  }
  return {add,restore,rename,changed,markCurrent,showCreated,scopes}
}
