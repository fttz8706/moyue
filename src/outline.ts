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
export function outline(main:HTMLElement) {
  const nav=document.querySelector<HTMLElement>('#outline')!
  const collapse=document.querySelector<HTMLButtonElement>('#collapse')!
  const progress=document.querySelector<HTMLElement>('.progress div')!
  const percent=document.querySelector<HTMLElement>('#percent')!
  const viewport=rowWindow(nav,i=>makeRow(visible[i]),{threshold:384,height:37,compactHeight:32})
  let selected:Row|undefined
  let rows:Row[]=[],visible:Row[]=[]
  let offsets:{at:number,item:Row}[]=[]
  let previous=-1,dirty=true,ticket=0
  let jump:(element:HTMLElement)=>void
  let markers=new Map<HTMLElement,number[]>()
  let inspect:(index:number)=>void
  const markedRows=new Map<number,Row>()
  let chosen:{index:number,at:number}|undefined

  function sync() {
    const top=main.scrollTop,max=main.scrollHeight-main.clientHeight
    const rate=max>0 ? Math.min(100,Math.max(0,Math.round(top*100/max))) : 100
    if(rate!==previous) {
      percent.textContent=rate+'%'
      progress.style.transform='scaleX('+rate/100+')'
      previous=rate
    }
    if(!rows.length) return
    if(dirty) {
      const origin=main.getBoundingClientRect().top-top
      offsets=[]
      for(const item of rows) {
        const rect=item.heading.element.getBoundingClientRect()
        if(rect.height) offsets.push({at:rect.top-origin,item})
      }
      dirty=false
    }
    const y=max>0 && max-top<2 ? Infinity : top+66
    // The last few sections can share the same maximum scroll offset.
    // Keep the chosen change selected until the reader scrolls away.
    if(chosen && Math.abs(chosen.at-top)>main.clientHeight*.35) chosen=undefined
    const candidate=(chosen && markedRows.get(chosen.index))??sectionAt(offsets,y)?.item??rows[0]
    const next=candidate.parent??candidate
    if(next===selected) return
    const old=nav.querySelector<HTMLElement>('[aria-current]')
    const from=old?.getBoundingClientRect().top
    old?.removeAttribute('aria-current')
    selected=next
    if(next.visible<0 || !nav.offsetHeight) return
    const el=viewport.reveal(next.visible)
    if(!el) return
    const distance=from===undefined?0:from-el.getBoundingClientRect().top
    el.style.setProperty('--from',Math.max(-72,Math.min(72,distance))+'px')
    el.setAttribute('aria-current','location')
  }
  function schedule() {
    if(!ticket) ticket=requestAnimationFrame(()=>{ticket=0;sync()})
  }
  function resize() {dirty=true;schedule()}
  const observer=new ResizeObserver(resize)
  const onShow=new ResizeObserver(()=>{
    if(selected && nav.offsetHeight && !nav.querySelector('[aria-current]')) {
      viewport.reveal(selected.visible)?.setAttribute('aria-current','location')
    }
  })
  onShow.observe(nav)
  main.addEventListener('scroll',schedule)
  function makeRow(item:Row) {
    const {heading,depth,branch,closed}=item
    const row=document.createElement('div')
    row.className='toc-row'
    row.style.setProperty('--indent',String(depth))
    if(item===selected) row.setAttribute('aria-current','location')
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
    button.onclick=()=>jump(heading.element)
    row.append(button)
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
    viewport.reset(visible.length)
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
  function set(article:HTMLElement,headings:Heading[],raw:boolean,navigate:(element:HTMLElement)=>void,preserve=false) {
    observer.disconnect()
    observer.observe(article)
    observer.observe(main)
    jump=navigate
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
  return {set,resize,mark,review}
}
