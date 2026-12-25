import { $,el,control,pop,nameOf } from './ui'
import {reveal} from './motion'
import {prefs} from './appearance'
import type {DocumentView} from './render'
import {summary} from '../native/search-summary'

function syncSections(article:HTMLElement) {
  let level=7
  for(const child of article.children) {
    if(!(child instanceof HTMLElement)) continue
    const h=/^H[1-6]$/.test(child.tagName)?Number(child.tagName[1]):7
    if(h<7 && h<=level) level=7
    child.classList.toggle('folded',level<7)
    if(level===7 && child.querySelector(':scope > .section-toggle[aria-expanded=false]')) level=h
  }
}
export function unfold(el:HTMLElement) {
  const article=el.closest('article')
  if(el.closest('.folded') && article) {
    for(const b of article.querySelectorAll<HTMLElement>('.section-toggle[aria-expanded=false]')) b.ariaExpanded='true'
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
  wide.onclose=()=>target.replaceChildren()
  target.onclick=e=>{
    e.preventDefault()
    const cell=(e.target as Element).closest('td,th')
    if(cell) {
      window.reader.write(cell.textContent || '')
      reveal(cell,[{background:'var(--selected)'},{background:'transparent'}],600)
      const hint=wide.querySelector('span')!
      hint.textContent='已复制单元格'
      setTimeout(()=>hint.textContent='点击单元格复制',1100)
    }
  }
  for(const wrap of article.querySelectorAll<HTMLElement>('.table-scroll')) {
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
    const node=(e.target as Element).closest<HTMLElement>('.tree-file,main a,.tab')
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
        const file=await window.reader.peek((path||href)!,!!href)
        if(!file || active!==node || !node.isConnected) return
        const meta=summary(file.text)
        caption=nameOf(file.path)
        title=meta.title || caption
        snippet=meta.snippet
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

export function minimap(main:HTMLElement,article:HTMLElement) {
  const map=$('#map'), thumb=$('#map b'), label=$('#map span')
  const canvas=$<HTMLCanvasElement>('#map canvas')
  const ctx=canvas.getContext('2d')!
  let sections:{at:number,title:string}[]=[]
  function sync() {
    const max=main.scrollHeight
    thumb.style.height=main.clientHeight/max*100+'%'
    thumb.style.top=main.scrollTop/max*100+'%'
  }
  function draw() {
    map.hidden=!prefs.map || main.scrollHeight<main.clientHeight*2.35 || main.clientWidth<770
    if(map.hidden) return
    const rect=main.getBoundingClientRect(),height=main.scrollHeight
    const top=rect.top-main.scrollTop
    canvas.width=60;canvas.height=map.clientHeight*2
    sections=[]
    const style=getComputedStyle(map)
    for(const node of article.children) {
      const b=node.getBoundingClientRect()
      if(!b.height) continue
      const at=(b.top-top)/height
      const h=/^H\d/.test(node.tagName)
      if(h) sections.push({at,title:node.textContent?.slice(0,36)||''})
      ctx.fillStyle=style.getPropertyValue(h?'--accent':'--dim').trim()
      ctx.globalAlpha=h?.94:.48
      if(h) ctx.fillRect(0,at*canvas.height,48,4)
      else {
        const lines=Math.min(6,Math.ceil(b.height/33))
        for(let i=0;i<lines;i++) ctx.fillRect(12,at*canvas.height+i*b.height*canvas.height/height/lines,i===lines-1?28:42,2)
      }
    }
    sync()
  }
  main.addEventListener('scroll',sync)
  const observer=new ResizeObserver(draw)
  observer.observe(article);observer.observe(main)
  new MutationObserver(draw).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-map']})
  map.onpointermove=e=>{
    const y=e.clientY-map.getBoundingClientRect().top
    const at=y/map.clientHeight
    label.textContent=sections.findLast(s=>s.at<=at)?.title || Math.round(at*100)+'%'
    label.style.top=y+'px'
    if(map.hasPointerCapture(e.pointerId)) main.scrollTop=main.scrollHeight*at-main.clientHeight*.4
  }
  map.onpointerdown=e=>{map.setPointerCapture(e.pointerId);map.onpointermove!(e)}
  return draw
}
