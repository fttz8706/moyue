import { $,el,control,pop } from './ui'
import {reveal} from './motion'
import {prefs} from './appearance'
import {readingLayout} from './fonts'
import {sectionAt} from './outline'
import type {DocumentView, Heading} from './render'

const levelOf=(node:Element)=>/^H[1-6]$/.test(node.tagName)?Number(node.tagName[1]):7

// A single fold affects only this heading and its descendants. Restoring
// saved folds or revealing a nested target still reconciles the whole article.
function syncSections(article:HTMLElement,start?:HTMLElement) {
  let level=7
  const end=start?levelOf(start):0
  for(let child:Element|null=start??article.firstElementChild;child;child=child.nextElementSibling) {
    if(!(child instanceof HTMLElement)) continue
    const h=levelOf(child)
    if(child!==start && h<=end) break
    if(h<7 && h<=level) level=7
    child.classList.toggle('folded',level<7)
    if(h<7 && level===7 && child.firstElementChild?.ariaExpanded==='false') level=h
  }
}
// Remember only presentation state. Heading slugs survive inserted paragraphs.
// For code and disclosures, key by content rather than a fragile child index.
export function rememberFolds(article:HTMLElement,headings:Heading[]) {
  const collapsed=new Set(headings.filter(h=>h.element.firstElementChild?.ariaExpanded==='false').map(h=>h.slug))
  const code=new Set(Array.from(article.querySelectorAll('pre.closed code'),c=>c.textContent))
  const summary=(d:HTMLDetailsElement)=>d.querySelector('summary')?.textContent
  const open=new Map(Array.from(article.querySelectorAll('details'),d=>[summary(d),d.open]))
  return (target=article,sections=headings)=>{
    let changed=false
    for(const {element,slug} of sections) {
      const toggle=element.firstElementChild
      if(!toggle?.classList.contains('section-toggle')) continue
      const expanded=String(!collapsed.has(slug))
      if(toggle.ariaExpanded!==expanded) {toggle.ariaExpanded=expanded;changed=true}
    }
    if(changed) syncSections(target)
    for(const pre of target.querySelectorAll('pre:has(.fold-code)')) {
      const closed=code.has(pre.querySelector('code')?.textContent??'')
      pre.classList.toggle('closed',closed)
      pre.querySelector('.fold-code')!.ariaPressed=String(closed)
    }
    for(const d of target.querySelectorAll('details')) d.open=open.get(summary(d))??d.open
  }
}

export function unfold(el:HTMLElement) {
  const article=el.closest('article')
  if(el.closest('.folded') && article) {
    let block:Element=el
    while(block.parentElement && block.parentElement!==article) block=block.parentElement
    let depth=levelOf(block)
    for(let prev=block.previousElementSibling;prev && depth>1;prev=prev.previousElementSibling) {
      if(levelOf(prev)>=depth) continue
      depth=levelOf(prev)
      const toggle=prev.querySelector(':scope > .section-toggle')
      if(toggle) toggle.ariaExpanded='true'
    }
    syncSections(article)
  }
  for(let d=el.closest('details'); d; d=d.parentElement?.closest('details') ?? null) d.open=true
  const collapsed=el.closest('pre.closed')
  if(collapsed) collapsed.querySelector<HTMLButtonElement>('.fold-code')?.click()
}

function lines(code:HTMLElement) {
  if(code.querySelector('.code-line')) return
  const walker=document.createTreeWalker(code,NodeFilter.SHOW_TEXT)
  const out=document.createDocumentFragment()
  let r=new Range(),n:Node|null,count=0
  r.setStart(code,0)
  function add() {
    const line=el('span','','code-line')
    line.dataset.number=String(++count)
    line.append(r.cloneContents())
    out.append(line)
  }
  while((n=walker.nextNode())) {
    const str=n.nodeValue!
    for(let i=str.indexOf('\n');i!==-1;i=str.indexOf('\n',i+1)) {
      r.setEnd(n,i)
      add()
      out.append('\n')
      r.setStart(n,i+1)
    }
  }
  r.setEnd(code,code.childNodes.length)
  if(!code.textContent?.endsWith('\n')) add()
  code.replaceChildren(out)
}

// A clipped 45 at the edge of a scroller can look like 5. Use the actual
// column boundaries and clip the table once, without changing cell contents
// or attaching an observer or animation to every row.
function tableEdges(wrap:HTMLElement,table:HTMLTableElement,cells:HTMLTableCellElement[],width:number,label:number) {
  const origin=table.getBoundingClientRect().left
  const columns=cells.slice(1).map(cell=>{
    const rect=cell.getBoundingClientRect()
    return {left:rect.left-origin,right:rect.right-origin}
  })
  // Keep a column visible while only the empty cell padding is cut off.
  const padding=parseFloat(getComputedStyle(cells[1]).paddingLeft)-1
  let last=-1
  function update() {
    if(last===wrap.scrollLeft) return
    last=wrap.scrollLeft
    const start=last+label,end=last+width
    const left=columns.find(c=>c.right>start)
    const right=columns.findLast(c=>c.left<end)
    const from=left && start-left.left>padding?left.right:start
    const to=right && right.right-end>padding?right.left:end
    // Show the whole viewport between two very wide columns. Otherwise keep
    // the label and the run of readable columns as two separate rectangles.
    table.style.setProperty('--visible-columns',to<=from+1 || from===start && to===end?'none':
      `polygon(0 0,${start}px 0,${start}px 100%,${from}px 100%,${from}px 0,${to}px 0,${to}px 100%,0 100%)`)
  }
  wrap.onscroll=update
  update()
}

// Keep short row labels next to distant values. A frozen cell must leave
// enough room for every other column, including after a zoom or split.
function pinTable(wrap:HTMLElement,expanded=false) {
  const table=wrap.querySelector<HTMLTableElement>(':scope > table')
  if(!table?.tHead) return
  const head=table.tHead
  const cells=head.rows[0]?.cells
  const simple=cells?.length>=3 && head.rows.length===1 && !table.querySelector('[colspan],[rowspan],table')
  const size=new ResizeObserver(()=>{
    if(simple) {
      const width=wrap.clientWidth,label=cells[0].getBoundingClientRect().width
      const row=Array.from(cells)
      const pin=width>0 && table.offsetWidth>width && label*3<=width &&
        row.every(cell=>cell.offsetWidth+label<=width)
      wrap.classList.toggle('pin-label',pin)
      wrap.style.setProperty('--label-width',pin?label+'px':'0px')
      if(pin) {
        wrap.style.setProperty('--table-height',table.offsetHeight+'px')
        tableEdges(wrap,table,row,width,label)
      } else {
        wrap.style.removeProperty('--table-height')
        wrap.onscroll=null
        table.style.removeProperty('--visible-columns')
      }
    }
    // The inline scroller traps vertical sticky positioning. Use its progress
    // through the reading pane to translate the real header instead.
    if(expanded) {
      wrap.style.scrollPaddingTop=head.offsetHeight+'px'
      return
    }
    const caption=table.caption?.getBoundingClientRect().height ?? 0
    const travel=table.getBoundingClientRect().height-caption-head.getBoundingClientRect().height
    wrap.style.setProperty('--head-start',wrap.clientTop+caption+'px')
    wrap.style.setProperty('--head-travel',Math.max(0,travel)+'px')
  })
  size.observe(table)
  size.observe(head)
  if(simple) {
    size.observe(wrap)
    size.observe(cells[0])
  }
  return size
}

export function enhance(article:HTMLElement,headings:Heading[],refresh:()=>void) {
  // One handler per article, including the reusable reference pane. Each
  // heading still has its own focusable, labelled native button.
  const toggle=el('button','','section-toggle')
  toggle.ariaLabel=toggle.title='折叠或展开章节'
  toggle.ariaExpanded='true'
  for(const {element,title,level} of headings) {
    if(element.parentElement!==article || !element.nextElementSibling) continue
    toggle.ariaDescription=level+' 级标题，'+title
    element.prepend(toggle.cloneNode())
  }
  article.onclick=e=>{
    const button=e.target
    if(!(button instanceof HTMLButtonElement) || !button.classList.contains('section-toggle')) return
    e.stopPropagation()
    const h=button.parentElement!
    button.ariaExpanded=String(button.ariaExpanded!=='true')
    syncSections(article,h)
    refresh()
    if(button.ariaExpanded==='true' && h.nextElementSibling)
      reveal(h.nextElementSibling,[{opacity:.2,translate:'0 -4px'},{opacity:1,translate:'none'}])
  }
  for(const head of article.querySelectorAll<HTMLElement>('.code-head')) {
    const pre=head.parentElement!
    const code=head.nextElementSibling as HTMLElement
    const tool=(className:string,button:HTMLButtonElement)=>{
      button.className=className
      button.ariaPressed=String(pre.classList.contains(className))
      head.append(button)
    }
    const numbers=control('ListOrdered','行号',()=>{
      lines(code)
      numbers.ariaPressed=String(pre.classList.toggle('numbered'))
      refresh()
    })
    const wrap=control('WrapText','自动换行',()=>wrap.ariaPressed=String(pre.classList.toggle('wrapped')))
    const theme=control('Palette','切换代码配色',()=>theme.ariaPressed=String(pre.classList.toggle('contrast')))
    const fold=control('ChevronDown','折叠或展开代码',()=>fold.ariaPressed=String(pre.classList.toggle('closed')))
    tool('numbered',numbers);tool('wrapped',wrap);tool('contrast',theme);tool('fold-code',fold)
  }
  for(const wrap of article.querySelectorAll<HTMLElement>('.table-scroll')) {
    pinTable(wrap)
    wrap.addEventListener('focusin',e=>{
      if(wrap.classList.contains('pin-label'))
        (e.target as Element).closest('td,th')?.scrollIntoView({block:'nearest',inline:'nearest'})
    })
    const box=el('div','','table-box')
    wrap.replaceWith(box)
    box.append(wrap,control('Maximize','放大表格',()=>showTable(wrap)))
  }
}

// The expanded table has one tab stop, even on a long sheet. Navigation
// uses the cloned cells so that the original selection and scroll stay put.
function showTable(wrap:HTMLElement) {
  const wide=$<HTMLDialogElement>('#wide')
  const target=wide.querySelector('article')!
  wide.querySelector('button')!.onclick=()=>wide.close()
  const hint=wide.querySelector('span')!,help=hint.textContent
  const table=wrap.firstElementChild!.cloneNode(true) as HTMLTableElement
  table.style.removeProperty('--visible-columns')
  // The dialog copies cell text. Only the original table opens its links.
  for(const link of table.querySelectorAll('a')) link.tabIndex=-1
  const simple=!table.querySelector('[colspan],[rowspan],table')
  target.replaceChildren(table)
  wide.showModal()
  target.scrollTo(0,0)
  const size=pinTable(target,true)
  let copiedCell=0,resetHint=0
  let selected:HTMLTableCellElement|undefined
  function select(cell:HTMLTableCellElement) {
    if(selected) selected.removeAttribute('tabindex')
    selected=cell
    cell.tabIndex=0
    const row=cell.parentElement as HTMLTableRowElement
    const names=simple && cell.tagName==='TD'?[row.cells[0],table.tHead?.rows[0]?.cells[cell.cellIndex]]
      .filter(other=>other && other!==cell).map(other=>other!.textContent):[]
    cell.ariaDescription=[...names,'第 '+(row.rowIndex+1)+' 行','第 '+(cell.cellIndex+1)+' 列'].join('，')
    cell.focus({preventScroll:true})
    cell.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  async function copy(cell:HTMLTableCellElement) {
    const id=++copiedCell
    clearTimeout(resetHint)
    const copied=await window.reader.write(cell.textContent || '')
    if(id!==copiedCell || !wide.open) return
    if(copied) reveal(cell,[{backgroundColor:'var(--selected)'},{}],600)
    hint.textContent=copied?'已复制单元格':'复制失败，请重试'
    resetHint=window.setTimeout(()=>hint.textContent=help,1100)
  }
  const first=table.querySelector<HTMLTableCellElement>('th,td')
  if(first) select(first)
  target.onclick=e=>{
    e.preventDefault()
    const cell=(e.target as Element).closest<HTMLTableCellElement>('td,th')
    if(cell) {select(cell);void copy(cell)}
  }
  target.onkeydown=e=>{
    if(!selected || e.target!==selected || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    const row=selected.parentElement as HTMLTableRowElement
    const rows=selected.closest('table')!.rows
    let index=row.rowIndex,column=selected.cellIndex
    switch(e.key) {
      case 'ArrowUp': index--;break
      case 'ArrowDown': index++;break
      case 'ArrowLeft': column--;break
      case 'ArrowRight': column++;break
      case 'Home': column=0;break
      case 'End': column=row.cells.length-1;break
      case 'Enter': case ' ':
        e.preventDefault()
        if(!e.repeat) void copy(selected)
        return
      default: return
    }
    e.preventDefault()
    if(index===row.rowIndex && !row.cells[column]) return
    const cells=rows[index]?.cells
    if(cells?.length) select(cells[Math.min(column,cells.length-1)])
  }
  // The close event is queued. By the time it fires the same dialog may
  // already contain a different table. Retire this copy during the close.
  wide.onbeforetoggle=event=>{
    if(event.newState!=='closed') return
    size?.disconnect()
    target.classList.remove('pin-label')
    target.style.removeProperty('--label-width')
    target.style.removeProperty('--table-height')
    target.style.scrollPaddingTop=''
    copiedCell++
    clearTimeout(resetHint)
    hint.textContent=help
    target.replaceChildren()
    target.onscroll=target.onkeydown=target.onclick=wide.onbeforetoggle=null
  }
}

export function previews(getView:()=>DocumentView|undefined) {
  const card=$('#excerpt')
  let timer=0,active:HTMLElement|undefined
  function hide(){card.hidden=true;active=undefined;clearTimeout(timer)}
  document.addEventListener('pointerover',e=>{
    const node=(e.target as Element).closest<HTMLElement>('.tree-file,main a,.tab,#adjacent button')
    if(active===node) return
    hide()
    if(!node || !prefs.previews) return
    active=node
    timer=window.setTimeout(async()=>{
      const path=node.dataset.path, href=node.getAttribute('href')
      let title='',snippet='',caption=''
      if(href?.startsWith('#')) {
        let key=href.slice(1)
        try {key=decodeURIComponent(key)} catch {return}
        const element=getView()?.anchors.get(key) || getView()?.anchors.get(key.toLowerCase())
        if(!element) return
        caption='本文章节'
        title=element.textContent||''
        snippet=element.nextElementSibling?.textContent?.trim().slice(0,145)||''
      } else if(href && /^https?:/i.test(href)) {
        try {caption='外部链接';title=new URL(href).hostname;snippet=href.slice(0,120)} catch {return}
      } else {
        if(!path && !href) return
        const file=await window.reader.excerpt((path||href)!,!!href)
        if(!file || active!==node || !node.offsetWidth) return
        caption=file.name
        title=file.title || caption
        snippet=file.snippet
      }
      if(!snippet && !title) return
      card.replaceChildren(el('small',caption),el('strong',title),el('div',snippet))
      pop(card,node.getBoundingClientRect(),node.classList.contains('tree-file'))
      reveal(card,[{opacity:.1,translate:'0 5px'},{opacity:1,translate:'none'}])
    },390)
  })
  document.addEventListener('scroll',hide,true)
  document.addEventListener('pointerdown',hide)
  document.addEventListener('keydown',hide)
  window.addEventListener('blur',hide)
}

export function minimap(main:HTMLElement) {
  const map=$('#map'),thumb=$('#map b'),label=$('#map span')
  type Section={at:number,title:string}
  type Preview={key:string,canvas:HTMLCanvasElement,sections:Section[]}
  const cache=new WeakMap<HTMLElement,Preview>()
  let article:HTMLElement,sections:Section[]=[],scale=0
  let photos:HTMLImageElement[]|undefined,pointerY:number|undefined
  function describe(clientY:number) {
    const y=clientY-map.getBoundingClientRect().top,at=y/map.clientHeight
    label.textContent=sectionAt(sections,at)?.title || Math.round(at*100)+'%'
    label.style.top=y+'px'
    return at
  }
  function sync() {
    if(map.hidden) return
    thumb.style.transform='translateY('+main.scrollTop*scale+'px)'
  }
  function draw() {
    if(!article) return
    const height=main.scrollHeight
    map.hidden=!prefs.map || height<main.clientHeight*2.35 || main.clientWidth<770
    if(map.hidden || !map.clientHeight) return
    const {size,font,spacing}=readingLayout(prefs)
    // A ResizeObserver can already have drawn the final layout by the time
    // image.decode() resolves. Two changed heights can cancel out while
    // shifting the chapter in between. Only vertical geometry affects the
    // map. A scaled photo can differ from its placeholder by 1/32 px in width.
    const top=main.getBoundingClientRect().top-main.scrollTop
    const boxes=photos?.map(img=>{
      const rect=img.getBoundingClientRect()
      return [rect.top-top,rect.height]
    })
    const key=[height,article.clientWidth,map.clientHeight,document.documentElement.dataset.theme,size,font,spacing,boxes].join('/')
    let preview=cache.get(article)
    if(preview?.key!==key) {
      const canvas=el('canvas')
      canvas.width=60
      canvas.height=map.clientHeight*2
      const ctx=canvas.getContext('2d')!
      const style=getComputedStyle(map)
      const accent=style.getPropertyValue('--accent').trim(),dim=style.getPropertyValue('--dim').trim()
      const titles:Section[]=[]
      // Dense documents can have more headings than vertical pixels.
      // Preserve every jump target while keeping the map readable.
      let lastLine=-1,lastHeading=-Infinity
      const stride=Math.max(1,Math.ceil(article.childElementCount/canvas.height))
      let index=0
      for(let node=article.firstElementChild;node;node=node.nextElementSibling) {
        const heading=node instanceof HTMLHeadingElement
        if(index++%stride && !heading) continue
        const b=node.getBoundingClientRect()
        if(!b.height) continue
        const at=(b.top-top)/height,y=at*canvas.height
        if(heading) {
          titles.push({at,title:node.textContent?.slice(0,36)||''})
          if(y-lastHeading>7) {
            lastHeading=y
            ctx.globalAlpha=.94
            ctx.fillStyle=accent
            ctx.fillRect(0,y,48,4)
          }
        } else if(y-lastLine>4 && y-lastHeading>4) {
          lastLine=Math.floor(y)
          ctx.globalAlpha=.48
          ctx.fillStyle=dim
          const lines=Math.min(6,Math.ceil(b.height/33))
          for(let i=0;i<lines;i++) ctx.fillRect(12,y+i*b.height*canvas.height/height/lines,i===lines-1?28:42,2)
        }
      }
      preview={key,canvas,sections:titles}
      cache.set(article,preview)
    }
    if(!preview.canvas.isConnected) map.querySelector('canvas')!.replaceWith(preview.canvas)
    sections=preview.sections
    scale=map.clientHeight/height
    thumb.style.height=main.clientHeight/height*100+'%'
    sync()
    if(pointerY!==undefined && map.matches(':hover')) describe(pointerY)
  }
  main.addEventListener('scroll',sync)
  const observer=new ResizeObserver(draw)
  new MutationObserver(draw).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-map']})
  map.onpointermove=e=>{
    pointerY=e.clientY
    const at=describe(pointerY)
    if(map.hasPointerCapture(e.pointerId)) main.scrollTop=main.scrollHeight*at-main.clientHeight*.4
  }
  map.onpointerleave=()=>{pointerY=undefined}
  map.onpointerdown=e=>{map.setPointerCapture(e.pointerId);map.onpointermove!(e)}
  return {
    set(next:HTMLElement,refresh=false,images?:HTMLImageElement[]) {
      article=next
      photos=images
      // An external edit can preserve the article and its dimensions
      // while changing the heading shown under the pointer.
      if(refresh) cache.delete(article)
      observer.disconnect()
      observer.observe(article)
      observer.observe(main)
      observer.observe(map)
    },
    redraw(){cache.delete(article);draw()},
    mediaLoaded(){
      if(!photos || photos.some(img=>!img.isConnected || !img.naturalWidth)) cache.delete(article)
      draw()
    }
  }
}
