import {icon} from './icons'
import {rowWindow} from './row-window'
import type {Heading} from './render'

export function sectionAt<T extends {at:number}>(sections:T[],at:number) {
  let lo=0,hi=sections.length
  while(lo<hi) {
    const mid=(lo+hi)>>>1
    if(sections[mid].at>at) hi=mid
    else lo=mid+1
  }
  return sections[lo-1]
}

type Row={heading:Heading,depth:number,branch:boolean,closed:boolean,visible:number,changes?:number[],parent?:Row}
type Section={at:number,item:Row,index:number}
const readingLine=66
const atEnd=(top:number,max:number)=>max>0 && max-top<2

function readingTime(refresh:()=>void) {
  const button=document.querySelector<HTMLButtonElement>('#reading-time')!
  const title=document.querySelector<HTMLElement>('#section-name')!
  const progress=document.querySelector<HTMLElement>('#section-percent')!
  const time=document.querySelector<HTMLElement>('#time')!
  let expanded=false
  button.onclick=()=>{expanded=!expanded;refresh()}
  return (words:number,sections:Section[],section:Section|undefined,top:number,max:number)=>{
    const disabled=sections.length<2 || max<=0 || !section
    const collapsed=disabled || !expanded
    if(button.disabled!==disabled) button.disabled=disabled
    if(title.hidden!==collapsed) {
      title.hidden=progress.hidden=collapsed
      if(collapsed) title.textContent=progress.textContent=''
    }
    const pressed=disabled?null:String(expanded)
    if(button.ariaPressed!==pressed) button.ariaPressed=pressed
    let label='约 '+Math.max(1,Math.ceil(words/350))+' 分钟'
    let hint=disabled?'':'显示章节进度与预计剩余时间'
    if(!collapsed) {
      const from=Math.max(0,section.at-readingLine)
      const next=sections[section.index+1]
      const to=next?next.at-readingLine:max
      const end=atEnd(top,max)
      const percent=end?100:Math.min(99,Math.max(0,Math.floor(100*(top-from)/Math.max(1,to-from))))
      const name=section.item.heading.title,part='本节 '+percent+'%'
      if(title.textContent!==name) title.textContent=name
      if(progress.textContent!==part) progress.textContent=part
      const left=Math.max(1,Math.ceil(words*(1-top/max)/350))
      label=end?'已到文末':'还需约 '+left+' 分钟'
      hint=name+' · '+part+' · 点击显示全文阅读时间'
    }
    if(time.textContent!==label) time.textContent=label
    if(button.title!==hint) button.title=hint
  }
}

export function outline(main:HTMLElement) {
  const nav=document.querySelector<HTMLElement>('#outline')!
  const panel=document.querySelector<HTMLElement>('#outline-panel')!
  const collapse=document.querySelector<HTMLButtonElement>('#collapse')!
  const progress=document.querySelector<HTMLElement>('.progress i')!
  const picker=document.querySelector<HTMLElement>('#progress-nav')!
  const adjacent=document.querySelector<HTMLElement>('#adjacent')!
  const percent=document.querySelector<HTMLElement>('#percent')!
  const viewport=rowWindow(nav,i=>makeRow(visible[i]),{threshold:384,height:37,compactHeight:32})
  let selected:Row|undefined
  let current:Heading|undefined
  let rows:Row[]=[],visible:Row[]=[]
  let offsets:Section[]=[],words=0
  const showTime=readingTime(sync)
  let previous=-1,dirty=true,ticket=0,deferred=false
  let jump:(element:HTMLElement)=>void
  let markers=new Map<HTMLElement,number[]>()
  let inspect:(index:number)=>void
  const markedRows=new Map<number,Row>()
  let chosen:{index:number,at:number}|undefined

  // While the reader browses the outline by keyboard, following a distant
  // scroll position would unmount the focused button from a windowed list.
  const browsing=()=>nav.contains(document.activeElement) && document.activeElement?.matches(':focus-visible')
  function sync() {
    const top=main.scrollTop,max=main.scrollHeight-main.clientHeight
    if(dirty) {
      const origin=main.getBoundingClientRect().top-top
      offsets=[]
      for(const item of rows) {
        const rect=item.heading.element.getBoundingClientRect()
        if(rect.height) offsets.push({at:rect.top-origin,item,index:offsets.length})
      }
      dirty=false
    }
    const away=max>0 && !atEnd(top,max)
    if(adjacent.hidden!==away) adjacent.hidden=away
    const rate=max>0 ? Math.min(100,Math.max(0,Math.round(top*100/max))) : 100
    if(rate!==previous) {
      percent.textContent=rate+'%'
      picker.ariaLabel='阅读导航 · 全文 '+rate+'%'
      progress.style.transform='scaleX('+rate/100+')'
      previous=rate
    }
    const y=atEnd(top,max)?Infinity:top+readingLine
    const section=sectionAt(offsets,y)??offsets[0]
    const heading=section?.item.heading
    if(current!==heading) {
      current=heading
      main.ariaDescription=current?'当前章节，'+current.title:null
      picker.ariaDescription=main.ariaDescription
    }
    showTime(words,offsets,section,top,max)
    if(!rows.length) return
    // The last few sections can share the same maximum scroll offset.
    // Keep the chosen change selected until the reader scrolls away.
    if(chosen && Math.abs(chosen.at-top)>main.clientHeight*.35) chosen=undefined
    const candidate=(chosen && markedRows.get(chosen.index))??section?.item??rows[0]
    const next=candidate.parent??candidate
    if(next===selected) return
    if(deferred) {selected=next;return}
    const old=nav.querySelector<HTMLElement>('[aria-current]')
    const from=old?.getBoundingClientRect().top
    if(old) indicate(old,false)
    selected=next
    if(next.visible<0 || !nav.offsetHeight) return
    const el=browsing()?viewport.row(next.visible):viewport.reveal(next.visible)
    if(!el) return
    const distance=from===undefined?0:from-el.getBoundingClientRect().top
    el.style.setProperty('--from',Math.max(-72,Math.min(72,distance))+'px')
    indicate(el,true)
  }
  function schedule() {
    if(!ticket) ticket=requestAnimationFrame(()=>{ticket=0;sync()})
  }
  function resize() {dirty=true;schedule()}
  const observer=new ResizeObserver(resize)
  function follow() {
    if(!selected || browsing() || !nav.offsetHeight) return
    const row=viewport.reveal(selected.visible)
    if(row) indicate(row,true)
  }
  function mountRows() {
    if(!nav.offsetHeight) return
    const mount=deferred
    if(mount) {
      deferred=false
      viewport.reset(visible.length)
    }
    if(mount || !nav.querySelector('[aria-current]')) follow()
  }
  const onShow=new ResizeObserver(mountRows)
  onShow.observe(nav)
  nav.addEventListener('focusout',e=>{
    if(e.relatedTarget instanceof Node && !nav.contains(e.relatedTarget)) requestAnimationFrame(follow)
  })
  main.addEventListener('scroll',schedule)
  function indicate(row:HTMLElement,active:boolean) {
    row.ariaCurrent=active?'location':null
    const button=row.querySelector<HTMLButtonElement>('.toc-link')!
    const item=visible[Number(row.dataset.index)]
    const fold=item.branch?(item.closed?'，已折叠':'，已展开'):''
    button.ariaDescription=(active?'当前章节，':'')+item.heading.level+' 级标题，第 '+(item.visible+1)+' 项，共 '+visible.length+' 项'+fold
  }
  function makeRow(item:Row) {
    const {heading,depth,branch,closed}=item
    const row=document.createElement('div')
    row.className='toc-row'
    row.style.setProperty('--indent',String(depth))
    row.dataset.index=String(item.visible)
    if(branch) {
      const button=document.createElement('button')
      button.className='twist'
      button.ariaLabel='折叠或展开 '+heading.title
      button.append(icon('ChevronDown',14))
      button.ariaExpanded=String(!closed)
      button.onclick=()=>{
        item.closed=!item.closed
        rebuild()
        viewport.reveal(item.visible)?.querySelector<HTMLButtonElement>('.twist')?.focus({preventScroll:true})
      }
      row.append(button)
    } else {
      const dot=document.createElement('span')
      dot.className='toc-dot'
      row.append(dot)
    }
    const button=document.createElement('button')
    button.className='toc-link'
    button.textContent=button.title=heading.title
    button.onclick=e=>{
      jump(heading.element)
      if(!e.detail) main.focus({preventScroll:true})
    }
    row.append(button)
    indicate(row,item===selected)
    if(item.changes?.length) {
      const marker=document.createElement('button')
      marker.className='toc-change'
      marker.title=heading.title+'，本节'+(closed?'及子章节':'')+'有 '+item.changes.length+' 处更新'
      marker.ariaLabel=marker.title
      marker.onclick=()=>inspect(item.changes![0])
      row.append(marker)
    }
    return row
  }
  function focusItem(index:number,control='.toc-link') {
    const row=viewport.reveal(index)
    const target=row?.querySelector<HTMLButtonElement>(control)??row?.querySelector<HTMLButtonElement>('.toc-link')
    target?.focus({preventScroll:true})
  }
  // A reload rebuilds the rows and then attaches the new change markers.
  // Resolve the old keyboard destination only after both steps. Generated
  // slug suffixes and row numbers can change when headings are inserted.
  function rememberFocus() {
    const button=document.activeElement
    if(!(button instanceof HTMLButtonElement)) return
    const inOutline=nav.contains(button)
    const item=inOutline?visible[Number(button.closest<HTMLElement>('.toc-row')?.dataset.index)]:
      button.matches('main .section-toggle')?rows.find(row=>row.heading.element===button.parentElement):undefined
    if(!item) return
    const {title,level}=item.heading
    const same=(row:Row)=>row.heading.title===title && row.heading.level===level
    const unique=rows.filter(same).length===1
    const control=button.matches('.twist')?'.twist':button.matches('.toc-change')?'.toc-change':'.toc-link'
    return ()=>{
      const matches=unique?rows.filter(same):[]
      const target=matches.length===1?matches[0]:undefined
      if(inOutline && visible.length && nav.offsetHeight) {
        if(!target) focusCurrent()
        else if(target.parent) focusItem(target.parent.visible)
        else focusItem(target.visible,control)
        return
      }
      const fold=!inOutline && target?.heading.element.querySelector<HTMLButtonElement>(':scope > .section-toggle')
      if(fold && fold.checkVisibility()) fold.focus({preventScroll:true})
      else main.focus({preventScroll:true})
    }
  }
  function focusCurrent() {
    mountRows()
    sync()
    focusItem(selected?.visible??0)
  }
  nav.onkeydown=e=>{
    if(e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    const row=(e.target as HTMLElement).closest<HTMLElement>('.toc-row')
    if(!row) return
    const index=Number(row.dataset.index)
    const item=visible[index]
    let next=index
    switch(e.key) {
      case 'Escape': main.focus({preventScroll:true});break
      case 'Home': next=0;break
      case 'End': next=visible.length-1;break
      case 'PageUp': case 'PageDown': {
        const page=Math.max(1,Math.floor(nav.clientHeight/row.offsetHeight)-1)
        next+=e.key==='PageUp'?-page:page
        break
      }
      case 'ArrowUp': next--;break
      case 'ArrowDown': next++;break
      case 'ArrowLeft': case 'ArrowRight': {
        const expand=e.key==='ArrowRight'
        if(item.branch && item.closed===expand) {
          item.closed=!expand
          rebuild()
        } else if(expand && item.branch) next++
        else if(!expand && item.depth) {
          while(next>0 && visible[next].depth>=item.depth) next--
        }
        break
      }
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
    if(e.key!=='Escape') focusItem(Math.max(0,Math.min(next,visible.length-1)))
  }
  function rebuild() {
    visible=[]
    markedRows.clear()
    let depth=Infinity
    for(const item of rows) {
      const updates=markers.get(item.heading.element)
      item.changes=updates?.slice()
      item.parent=item.depth>depth?visible.at(-1):undefined
      if(updates) for(const index of updates) markedRows.set(index,item)
      if(item.parent) {
        item.visible=-1
        if(updates) (item.parent.changes??=[]).push(...updates)
        continue
      }
      item.visible=visible.length
      visible.push(item)
      depth=item.closed?item.depth:Infinity
    }
    // Compute the current chapter for the footer even with the panel closed.
    // Build its buttons on first reveal, including for short documents.
    deferred=panel.hidden && visible.length>0
    viewport.reset(deferred?0:visible.length)
    const closed=rows.every(item=>!item.branch || item.closed)
    collapse.replaceChildren(icon(closed?'ChevronsUpDown':'ChevronsDownUp',16))
    collapse.title=closed?'展开全部':'折叠全部'
    collapse.ariaLabel=collapse.title
    schedule()
  }
  collapse.onclick=()=>{
    const close=rows.some(item=>item.branch && !item.closed)
    for(const item of rows) if(item.branch) item.closed=close
    rebuild()
    // Expanding a long outline may leave the current heading outside the mounted rows.
    if(!close && selected) viewport.reveal(selected.visible)
  }
  function set(article:HTMLElement,headings:Heading[],raw:boolean,navigate:(element:HTMLElement)=>void,preserve=false,wordCount=0) {
    observer.disconnect()
    observer.observe(article)
    observer.observe(main)
    jump=navigate
    words=wordCount
    markers=new Map()
    chosen=undefined
    selected=undefined
    dirty=true
    offsets=[]
    const collapsed=new Set(preserve?rows.filter(row=>row.closed).map(row=>row.heading.slug):[])
    const levels:number[]=[]
    rows=headings.map((heading,i)=>{
      while(levels.length && levels.at(-1)!>=heading.level) levels.pop()
      const depth=levels.length
      levels.push(heading.level)
      return {heading,depth,branch:headings[i+1]?.level>heading.level,closed:collapsed.has(heading.slug),visible:-1}
    })
    collapse.hidden=!rows.some(r=>r.branch)
    if(!preserve) nav.scrollTop=0
    rebuild()
    if(!rows.length) {
      const message=document.createElement('div')
      message.className='empty'
      message.textContent=raw?'文本模式下不显示大纲':'此文档没有标题'
      nav.append(message)
    }
    sync()
  }
  function mark(next:Map<HTMLElement,number[]>,go:(i:number)=>void) {
    if(!markers.size && !next.size) return
    markers=next
    inspect=go
    if(rows.length) rebuild()
  }
  function review(index?:number) {
    chosen=index===undefined?undefined:{index,at:main.scrollTop}
    resize()
  }
  return {set,resize,mark,review,focusCurrent,rememberFocus,changeSection:(index:number)=>markedRows.get(index)?.heading.title,
    current:()=>{sync();return current}}
}
