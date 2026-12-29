import { $,el,control,pop } from './ui'
import {reveal} from './motion'
import {prefs} from './appearance'
import {readingLayout} from './fonts'
import {sectionAt} from './outline'
import type {DocumentView, Heading} from './render'

const levelOf=(node:Element)=>/^H[1-6]$/.test(node.tagName)?Number(node.tagName[1]):7

function syncSections(article:HTMLElement) {
  let level=7
  for(const child of article.children) {
    if(!(child instanceof HTMLElement)) continue
    const h=levelOf(child)
    if(h<7 && h<=level) level=7
    child.classList.toggle('folded',level<7)
    if(level===7 && child.querySelector(':scope > .section-toggle[aria-expanded=false]')) level=h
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

// The horizontal scroller would trap position:sticky. Use its progress through
// the reading pane to move the real header, keeping cell widths and selection.
function pinTableHead(wrap:HTMLElement) {
  const table=wrap.querySelector<HTMLTableElement>(':scope > table')
  if(!table?.tHead) return
  const head=table.tHead
  const size=new ResizeObserver(()=>{
    const caption=table.caption?.getBoundingClientRect().height ?? 0
    const travel=table.getBoundingClientRect().height-caption-head.getBoundingClientRect().height
    wrap.style.setProperty('--head-start',wrap.clientTop+caption+'px')
    wrap.style.setProperty('--head-travel',Math.max(0,travel)+'px')
  })
  size.observe(table)
  size.observe(head)
}

export function enhance(article:HTMLElement,refresh:()=>void) {
  for(const h of article.querySelectorAll<HTMLElement>(':scope > :is(h1,h2,h3,h4,h5,h6)')) {
    if(!h.nextElementSibling) continue
    const button=control('ChevronDown','折叠或展开章节',()=>{
      button.ariaExpanded=String(button.ariaExpanded!=='true')
      syncSections(article)
      refresh()
      if(button.ariaExpanded==='true') reveal(h.nextElementSibling!,[{opacity:.2,translate:'0 -4px'},{opacity:1,translate:'none'}])
    })
    button.className='section-toggle'
    button.ariaExpanded='true'
    h.prepend(button)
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
  const wide=$<HTMLDialogElement>('#wide')
  const target=wide.querySelector('article')!
  wide.querySelector('button')!.onclick=()=>wide.close()
  const hint=wide.querySelector('span')!
  let copiedCell=0,resetHint=0
  wide.onclose=()=>{
    copiedCell++
    clearTimeout(resetHint)
    hint.textContent='点击单元格复制'
    target.replaceChildren()
  }
  target.onclick=async e=>{
    e.preventDefault()
    const cell=(e.target as Element).closest('td,th')
    if(cell) {
      const id=++copiedCell
      clearTimeout(resetHint)
      const copied=await window.reader.write(cell.textContent || '')
      if(id!==copiedCell || !wide.open) return
      if(copied) reveal(cell,[{background:'var(--selected)'},{background:'transparent'}],600)
      hint.textContent=copied?'已复制单元格':'复制失败，请重试'
      resetHint=window.setTimeout(()=>hint.textContent='点击单元格复制',1100)
    }
  }
  for(const wrap of article.querySelectorAll<HTMLElement>('.table-scroll')) {
    pinTableHead(wrap)
    const box=el('div','','table-box')
    wrap.replaceWith(box)
    box.append(wrap,control('Maximize','放大表格',()=>{
      target.replaceChildren(wrap.firstElementChild!.cloneNode(true))
      wide.showModal()
      target.scrollTo(0,0)
    }))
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
    const key=[height,article.clientWidth,map.clientHeight,document.documentElement.dataset.theme,size,font,spacing].join('/')
    let preview=cache.get(article)
    if(preview?.key!==key) {
      const top=main.getBoundingClientRect().top-main.scrollTop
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
  }
  main.addEventListener('scroll',sync)
  const observer=new ResizeObserver(draw)
  new MutationObserver(draw).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-map']})
  map.onpointermove=e=>{
    const y=e.clientY-map.getBoundingClientRect().top
    const at=y/map.clientHeight
    label.textContent=sectionAt(sections,at)?.title || Math.round(at*100)+'%'
    label.style.top=y+'px'
    if(map.hasPointerCapture(e.pointerId)) main.scrollTop=main.scrollHeight*at-main.clientHeight*.4
  }
  map.onpointerdown=e=>{map.setPointerCapture(e.pointerId);map.onpointermove!(e)}
  return {
    set(next:HTMLElement) {
      article=next
      observer.disconnect()
      observer.observe(article)
      observer.observe(main)
      observer.observe(map)
    },
    redraw(){cache.delete(article);draw()}
  }
}
