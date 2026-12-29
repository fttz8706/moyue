import {rowWindow} from './row-window'
import {control,el,$} from './ui'
import {icon} from './icons'
import type {Heading} from './render'

type Target={element:HTMLElement,title:string,depth:number,number:number,offset?:number}
type Page={article:HTMLElement,headings:Heading[],current?:Heading}

function targets(page:Page):Target[] {
  if(page.headings.length) return page.headings.map(({element,title,level},i)=>({element,title,depth:level-1,number:i+1}))
  // A plain text file (or a single long paragraph) has no structural stops.
  // Point to the very same character in the excerpt and in the jump range.
  const only=page.article.childElementCount===1 && page.article.firstElementChild
  if(only instanceof HTMLElement && only.childNodes.length===1 && only.firstChild instanceof Text && only.firstChild.length>600) {
    const text=only.firstChild.data
    const count=Math.min(2000,Math.ceil(text.length/600))
    return Array.from({length:count},(_,i)=>{
      let offset=Math.floor(i*text.length/count)
      if(/[\uDC00-\uDFFF]/.test(text[offset])) offset--
      return {element:only,offset,title:'第 '+(i+1)+' 段',depth:0,number:i+1}
    })
  }
  return Array.from(page.article.children,(child,i)=>({
    element:child as HTMLElement,title:'第 '+(i+1)+' 段',depth:0,number:i+1
  }))
}

function excerpt(page:Page,item:Target) {
  const {element,offset}=item
  if(offset!==undefined) return (element.firstChild as Text).data.slice(offset,offset+180)
  const heading=!!page.headings.length
  const walk=document.createTreeWalker(heading?page.article:element,NodeFilter.SHOW_TEXT)
  walk.currentNode=element
  let sample='',last:Element|null=null
  for(let node=walk.nextNode();node && sample.length<180;node=walk.nextNode()) {
    if(heading && element.contains(node)) continue
    const parent=node.parentElement!
    if(heading && parent.closest('h1,h2,h3,h4,h5,h6')) break
    if(parent.closest('button,.code-head,.katex-mathml,[hidden],[aria-hidden=true]')) continue
    const block=parent.closest('p,li,td,th,pre,blockquote')
    if(last!==block && sample) sample+=' '
    sample+=(node.nodeValue||'').slice(0,180)
    last=block
  }
  return sample
}

function anchor(item:Target) {
  if(item.offset===undefined) return
  const range=new Range()
  range.setStart(item.element.firstChild!,item.offset)
  range.collapse(true)
  return range
}

export function sectionPicker(main:HTMLElement,active:()=>Page|undefined,go:(element:HTMLElement,at?:Range)=>void) {
  const trigger=$<HTMLButtonElement>('#progress-nav')
  const card=el('div','','floating')
  card.id='section-picker'
  card.popover='auto'
  card.role='dialog'
  card.ariaLabel='阅读导航'
  const head=el('div','','picker-head')
  const input=el('input')
  input.placeholder='搜索章节'
  input.ariaLabel='筛选阅读位置'
  input.autocomplete='off'
  input.spellcheck=false
  input.role='combobox'
  input.ariaExpanded='true'
  const list=el('div')
  list.id='section-options'
  list.role='listbox'
  list.ariaLabel='阅读位置'
  input.setAttribute('aria-controls',list.id)
  const preview=el('p')
  preview.id='section-excerpt'
  preview.ariaLive='polite'
  const sample=el('div','','picker-sample')
  sample.append(preview)
  const foot=el('div','','picker-foot')
  const label=el('span')
  const confirm=el('button','跳到这里')
  confirm.append(icon('CornerDownLeft',14))
  const cancel=control('X','关闭阅读导航',()=>close(true),16)
  head.append(icon('Search',16),input,cancel)
  foot.append(label,confirm)
  card.append(head,list,sample,foot)
  document.body.append(card)
  let page:Page|undefined,all:Target[]=[],matches:Target[]=[],current:Target|undefined,selected=0
  const viewport=rowWindow(list,i=>{
    const item=matches[i],row=el('div','','picker-row')
    row.id='section-item-'+item.number
    row.role='option'
    row.ariaSelected=String(i===selected)
    row.ariaPosInSet=String(i+1)
    row.ariaSetSize=String(matches.length)
    if(item===current) row.ariaCurrent='location'
    const text=el('span',item.title)
    text.style.paddingLeft=Math.min(4,item.depth)*10+'px'
    row.append(el('small',String(item.number)),text)
    if(item===current) row.append(el('small','正在读'))
    row.onmousedown=e=>e.preventDefault()
    row.onclick=()=>{choose(i);input.focus({preventScroll:true})}
    return row
  },{threshold:80,height:35,compactHeight:32})

  function choose(index:number) {
    if(!page) return
    selected=Math.max(0,Math.min(index,matches.length-1))
    const item=matches[selected]
    list.querySelector<HTMLElement>('[aria-selected=true]')?.setAttribute('aria-selected','false')
    confirm.disabled=!item
    label.textContent=item?(selected+1)+' / '+matches.length:'没有匹配的位置'
    if(!item) {
      input.removeAttribute('aria-activedescendant')
      preview.textContent='试试其他关键词'
      return
    }
    const row=viewport.reveal(selected)!
    row.ariaSelected='true'
    input.setAttribute('aria-activedescendant',row.id)
    const sample=excerpt(page,item).replace(/\s+/g,' ').trim()
    preview.textContent=Array.from(sample).slice(0,150).join('') || '本节没有正文摘录'
  }
  function filter() {
    const query=input.value.trim().toLowerCase()
    matches=query?all.filter(item=>item.title.toLowerCase().includes(query)):all
    list.scrollTop=0
    selected=query || !current?0:all.indexOf(current)
    viewport.reset(matches.length)
    choose(selected)
  }
  function close(focus=false) {
    if(!card.matches(':popover-open')) return
    card.hidePopover()
    if(focus) trigger.focus({preventScroll:true})
  }
  function position() {
    const box=trigger.getBoundingClientRect()
    card.style.right=Math.max(10,innerWidth-box.right)+'px'
    card.style.bottom=innerHeight-box.top+7+'px'
  }
  function open() {
    page=active()
    if(!page) return
    all=targets(page)
    current=all.find(t=>t.element===page!.current?.element)
    if(!current && !page.headings.length) {
      const line=main.getBoundingClientRect().top+66
      let lo=0,hi=all.length
      while(lo<hi) {
        const mid=(lo+hi)>>>1
        if((anchor(all[mid])??all[mid].element).getBoundingClientRect().top<=line) lo=mid+1
        else hi=mid
      }
      current=all[Math.max(0,lo-1)]
    }
    input.value=''
    input.placeholder=page.headings.length?'搜索章节':'按段落浏览'
    trigger.ariaExpanded='true'
    position()
    filter()
    input.focus({preventScroll:true})
  }
  trigger.popoverTargetElement=card
  card.ontoggle=()=>{
    if(card.matches(':popover-open')) return open()
    trigger.ariaExpanded='false'
    page=current=undefined
    matches=all=[]
    viewport.reset(0)
    preview.textContent=''
  }
  confirm.onclick=()=>{
    const item=matches[selected]
    if(!page || !item || !main.contains(item.element)) return
    close()
    go(item.element,anchor(item))
  }
  input.oninput=filter
  card.onkeydown=e=>{
    if(e.isComposing) return
    if(e.key==='Escape') close(true)
    else if(e.key==='Enter' && e.target===input) confirm.click()
    else if(e.key==='ArrowDown') choose(selected+1)
    else if(e.key==='ArrowUp') choose(selected-1)
    else if(e.key==='PageDown') choose(selected+5)
    else if(e.key==='PageUp') choose(selected-5)
    else if(e.key==='Home' && !input.value) choose(0)
    else if(e.key==='End' && !input.value) choose(matches.length-1)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  window.addEventListener('resize',()=>{if(card.matches(':popover-open')) position()})
  return {close}
}
