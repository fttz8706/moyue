import {relocated} from '../native/paths'
import { $,el,control,nameOf,read } from './ui'
import {icon} from './icons'
import {marker,placeSelection,excerptText} from './selection'
import {quoteCard} from './quote-card'
import {reveal} from './motion'
import {unfold} from './reading'
import type {TextIndex} from './text-index'
import type {QuoteAnchor} from './quote-anchor'
import type {Heading} from './render'
import {colors,labels} from './note-library'

export type Mark = QuoteAnchor & {
  id:string,path:string,color:string,note:string,bookmark:boolean,updated?:number,feedback?:boolean
}
const key='moyue.annotations'
export function annotations(main:HTMLElement,article:()=>HTMLElement,indexed:()=>TextIndex,toast:(s:string)=>void,
  onSave:()=>void,onRelease:()=>void,readAloud:(range:Range)=>void) {
  const bar=$('#selection')
  const dialog=$<HTMLDialogElement>('#note')
  let marks=read<Mark[]>(key,[])
  let path='',enabled=false
  let pending:Range|undefined
  let operation=0,headings:Heading[]=[]
  let linking:Mark|undefined
  let draft:Mark|undefined
  let waiting:{path:string,done:PromiseWithResolvers<string>}|undefined
  const nextOpen=el('small','','note-open')
  nextOpen.role='status'
  function showNextOpen() {
    nextOpen.textContent=waiting?.path?'保存或取消后打开「'+nameOf(waiting.path)+'」':'保存或取消后继续打开文件'
  }
  // Finder can ask to open a file while a modal note has keyboard focus.
  // Keep composition in the same textarea until the reader dismisses it.
  const editing=()=>!!draft && dialog.open
  function deferOpen(target:string) {
    if(!editing()) return
    waiting??={path:target,done:Promise.withResolvers<string>()}
    waiting.path=target
    showNextOpen()
    return waiting.done.promise
  }
  dialog.addEventListener('close',()=>{
    if(dialog.open || !waiting) return
    waiting.done.resolve(waiting.path)
    waiting=undefined
    nextOpen.textContent=''
  })
  const linkBar=el('div')
  linkBar.id='relink'
  linkBar.hidden=true
  main.before(linkBar)
  function chapter(node:Node) {
    let lo=0,hi=headings.length
    while(lo<hi) {
      const mid=(lo+hi)>>>1
      if(headings[mid].element===node || headings[mid].element.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING) lo=mid+1
      else hi=mid
    }
    return headings[lo-1]?.title||''
  }
  const section=(node:Node)=>chapter(node).slice(0,180)||'开头'
  function location(m:Mark) {
    const r=anchored.get(m.id)
    if(enabled && m.path===path && r) return {start:indexed().startOf(r),section:section(r.startContainer)}
  }
  const missing=(m:Mark)=>enabled && m.path===path && !anchored.has(m.id)
  const anchored=new Map<string,Range>()
  let painted:TextIndex|undefined
  function attach(m:Mark,index:TextIndex) {
    const r=index.find(m)
    if(!r) return
    anchored.set(m.id,r)
    if(m.bookmark) return
    if(!CSS.highlights.has(m.color)) CSS.highlights.set(m.color,new Highlight())
    CSS.highlights.get(m.color)!.add(r)
  }
  function paint() {
    const local=enabled ? marks.filter(m=>m.path===path) : []
    const index=local.length ? indexed() : undefined
    if(index && index===painted) return
    anchored.clear()
    colors.forEach(c=>CSS.highlights.delete(c))
    painted=index
    if(index) for(const m of local) attach(m,index)
  }
  function update(m:Mark,remove:boolean) {
    if(!enabled || m.path!==path) return
    const index=indexed()
    if(painted!==index) return paint()
    const old=anchored.get(m.id)
    if(old) {
      anchored.delete(m.id)
      for(const color of colors) {
        const set=CSS.highlights.get(color)
        if(set?.delete(old) && set.size===0) CSS.highlights.delete(color)
      }
    }
    if(!remove) attach(m,index)
  }
  function store(m:Mark,remove=false,message='') {
    if(!m.note || m.bookmark) delete m.feedback
    const next=marks.filter(x=>x.id!==m.id)
    if(!remove) next.unshift({...m,updated:Date.now()})
    try {localStorage.setItem(key,JSON.stringify(next))}
    catch {toast('本机存储空间不足，未保存');return}
    marks=next
    onSave()
    update(m,remove)
    dialog.close()
    getSelection()?.removeAllRanges()
    bar.hidden=true
    toast(message || (remove?'已移除':m.bookmark?'书签已保存':m.feedback?'已加入本篇反馈':m.note?'批注已保存':'已高亮，可在「批注」中查看'))
    return true
  }
  function create(bookmark=false,range=pending) {
    if(!range || !article().contains(range.commonAncestorContainer)) return
    const result=indexed().capture(range,bookmark?145:undefined)
    if(!result?.quote.trim()) return
    if(result.quote.length>15000){toast('请选择较短的段落');return}
    return {...result,section:section(range.startContainer),id:crypto.randomUUID(),color:'jade',bookmark,note:'',path}
  }
  function bookmark() {
    if(!enabled) return toast('请切换回排版阅读')
    let range=bar.hidden ? undefined : pending
    if(!range) {
      const bounds=main.getBoundingClientRect()
      const block=[...article().querySelectorAll('p,li,pre,h1,h2,h3,h4,h5,h6,td')].find(node=>{
        const rect=node.getBoundingClientRect()
        return rect.bottom>bounds.top+32 && rect.top<bounds.bottom && node.textContent?.trim()
      })
      if(block) {range=new Range();range.selectNodeContents(block)}
    }
    const m=create(true,range)
    if(!m) return toast('请先选中要添加书签的文字')
    store(m)
  }
  const caption=(m:Mark)=>[nameOf(m.path),location(m)?.section||m.section].filter(Boolean).join(' · ')
  function sheet(title:string,m:Mark,kind:'note'|'translation'='note') {
    bar.hidden=true
    dialog.onkeydown=null
    dialog.dataset.kind=kind
    dialog.dataset.color=m.bookmark?'':m.color
    dialog.ariaLabel=title
    const head=el('div','','sheet-head')
    const badge=el('span','','note-badge')
    badge.append(icon(kind==='translation'?'Languages':m.bookmark?'Bookmark':'NotebookPen',17))
    const name=el('small',caption(m))
    name.title=name.textContent || ''
    head.append(badge,el('strong',title),name,control('X','关闭',()=>dialog.close(),16))
    const excerpt=el('blockquote',m.quote)
    excerpt.dir='auto'
    dialog.replaceChildren(head,excerpt)
    if(m.quote.length>125) {
      const more=el('button','展开引文','expand-quote')
      more.ariaExpanded='false'
      more.onclick=()=>{
        const open=excerpt.classList.toggle('expanded')
        more.textContent=open?'收起引文':'展开引文'
        more.ariaExpanded=String(open)
      }
      dialog.append(more)
    }
  }
  function edit(mark:Mark) {
    const m={...mark}
    draft=m
    const existing=marks.some(n=>n.id===m.id)
    sheet(m.bookmark?'编辑书签':existing?'高亮与批注':'写批注',m)
    const input=el('textarea')
    input.placeholder='记下你的想法…'
    input.ariaLabel='批注内容'
    input.maxLength=10000
    input.value=m.note
    input.autofocus=true
    input.dir='auto'
    const tools=el('div','','sheet-actions')
    const save=el('button','保存','primary')
    save.append(el('kbd','⌘ ↵'))
    save.title='保存批注  ⌘ Enter'
    const feedback=el('input')
    feedback.type='checkbox'
    feedback.checked=m.feedback===true
    save.onclick=()=>store({...m,note:input.value.trim(),feedback:feedback.checked || undefined})
    if(!m.bookmark) {
      const choices=el('div','','note-colors')
      choices.role='group'
      choices.ariaLabel='高亮颜色'
      colors.forEach((c,i)=>{
        const b=el('button','','swatch')
        b.dataset.color=c;b.title=labels[i];b.ariaLabel=b.title
        b.ariaPressed=String(c===m.color)
        b.append(icon('Check',14))
        b.onclick=()=>{
          dialog.dataset.color=m.color=c
          choices.querySelectorAll('button').forEach(n=>n.ariaPressed=String(n===b))
          input.focus({preventScroll:true})
        }
        choices.append(b)
      })
      tools.append(choices)
    }
    if(existing) tools.append(control('Trash2','删除',()=>store(m,true),16))
    const cancel=el('button','取消','cancel')
    cancel.onclick=()=>dialog.close()
    tools.append(cancel,save)
    const area=el('div','','note-sharing')
    const help=el('small')
    const checkbox=el('label')
    checkbox.append(feedback,'加入反馈')
    area.append(checkbox,help)
    area.hidden=m.bookmark || !m.path
    let retry:HTMLButtonElement|undefined
    if(existing && missing(m)) {
      const warning=el('div','原句待确认，当前不会复制这条反馈。','note-lost')
      retry=el('button','重新关联')
      retry.onclick=()=>relink(m)
      warning.append(retry)
      dialog.append(warning)
    }
    function message() {
      feedback.disabled=!input.value.trim()
      if(feedback.disabled) feedback.checked=false
      help.textContent=feedback.disabled?'写下意见后可加入反馈':feedback.checked?'在「书签与批注」核对，不会自动发送':'仅保存在本机'
      if(retry) {
        retry.disabled=input.value!==mark.note || m.color!==mark.color || feedback.checked!==!!mark.feedback
        if(retry.disabled) help.textContent='请先保存修改，再重新关联'
      }
    }
    input.oninput=feedback.onchange=message
    tools.addEventListener('click',message)
    message()
    dialog.append(input,area,nextOpen,tools)
    dialog.showModal()
    input.focus()
    dialog.onkeydown=e=>{
      if((e.ctrlKey||e.metaKey) && e.key==='Enter' && !e.isComposing) {
        e.preventDefault()
        save.click()
      }
    }
  }
  function translate(m:Mark) {
    sheet('中英对照',m,'translation')
    const local=el('button','本机翻译','primary')
    const online=el('button','发送选段并翻译')
    const direction=el('button')
    let lang:'zh'|'en'=/[\u4e00-\u9fa5]/.test(m.quote)?'en':'zh'
    const update=()=>direction.textContent=lang==='zh'?'英 → 中':'中 → 英'
    direction.onclick=()=>{lang=lang==='zh'?'en':'zh';update()}
    update()
    const message=el('div','','translation')
    const note=el('small','本机翻译使用已安装的 Ollama 模型。在线翻译会将上方选段发送给 MyMemory。')
    const over=new TextEncoder().encode(m.quote).length>500
    if(over) note.textContent+=' 在线翻译限 500 字节，请缩短选段。'
    online.disabled=over
    async function run(onDevice:boolean) {
      const id=++operation
      message.textContent='正在翻译…'
      local.disabled=online.disabled=direction.disabled=true
      const text=await window.reader.translate(m.quote,lang,onDevice)
      if(operation!==id) return
      message.textContent=text || (onDevice?'请先启动 Ollama 并安装支持中英文的本地模型。选段上限为 6,000 字。':'在线服务暂时不可用，或已达到额度上限。')
      local.disabled=direction.disabled=false
      online.disabled=over
    }
    local.onclick=()=>void run(true)
    online.onclick=()=>void run(false)
    const tools=el('div','','sheet-actions')
    tools.append(direction,online,local)
    dialog.append(message,note,tools)
    dialog.showModal()
  }
  function endLink() {
    if(!linking) return
    linking=undefined
    linkBar.hidden=bar.hidden=true
    linkBar.replaceChildren()
    getSelection()?.removeAllRanges()
    onRelease()
  }
  function relink(mark:Mark) {
    if(!missing(mark)) return
    linking=mark
    dialog.close()
    const cancel=el('button','取消')
    cancel.onclick=endLink
    const original=el('span',mark.quote)
    original.title=mark.quote
    linkBar.replaceChildren(icon('Link2'),el('strong','请选中对应的新原文'),original,cancel)
    linkBar.hidden=false
    main.focus({preventScroll:true})
  }
  function confirmLink() {
    const old=linking
    if(!old || old.path!==path) return
    const next=create(old.bookmark)
    if(!next) return
    sheet('重新关联批注',old)
    const label=el('small','原摘录')
    dialog.querySelector('blockquote')!.before(label)
    const actions=el('div','','sheet-actions')
    const cancel=el('button','取消','cancel')
    cancel.onclick=()=>dialog.close()
    const confirm=el('button','确认关联','primary')
    confirm.onclick=()=>{
      if(old!==linking || path!==old.path) return
      const m={...next,id:old.id,color:old.color,note:old.note,feedback:old.feedback}
      if(store(m,false,'已重新关联，意见已保留')) endLink()
    }
    actions.append(cancel,confirm)
    dialog.append(el('small','新原文 · '+next.section),el('blockquote',next.quote),actions)
    dialog.dataset.kind='link'
    dialog.showModal()
  }
  function show() {
    const sel=getSelection()
    if(!enabled || !sel?.rangeCount || sel.isCollapsed || !article().contains(sel.anchorNode) || !article().contains(sel.focusNode)) {
      bar.hidden=true
      return
    }
    pending=sel.getRangeAt(0).cloneRange()
    if(linking) {
      const attach=control('Link2','关联到这里',confirmLink)
      attach.append('关联到这里')
      attach.className='annotate'
      bar.replaceChildren(attach)
      placeSelection(bar,pending,main)
      return
    }
    const pens=el('div','','pens')
    pens.role='group'
    pens.ariaLabel='高亮颜色'
    colors.forEach((c,i)=>{
      const b=marker(c,labels[i]+'高亮')
      b.onclick=()=>{const m=create();if(m)store({...m,color:c})}
      pens.append(b)
    })
    const write=control('NotebookPen','写批注',()=>{const m=create();if(m) edit(m)},16)
    write.append('批注')
    write.className='annotate'
    bar.replaceChildren(pens,el('span','','divider'),write,
      control('BookmarkPlus','添加书签',bookmark,17),control('Languages','中英对照',()=>{const m=create();if(m)translate(m)},18),
      control('Volume2','朗读选文',()=>{
        if(!pending) return
        bar.hidden=true
        sel.removeAllRanges()
        readAloud(pending)
      },17),
      control('ImageDown','摘录卡片',()=>{
        if(!pending) return
        const text=excerptText(article(),pending)
        if(text===undefined) return toast('摘录过长，请缩短选文后重试')
        const title=chapter(pending.startContainer)
        bar.hidden=true
        sel.removeAllRanges()
        quoteCard(text,nameOf(path),title,toast)
      },17),
      control('Copy','复制选文',async()=>{
        const copied=await window.reader.write(sel.toString())
        if(copied) bar.hidden=true
        toast(copied?'选文已复制':'复制失败，请重试')
      },16))
    placeSelection(bar,pending,main)
    if(!bar.hidden) reveal(bar,[{opacity:0,translate:bar.dataset.side==='below'?'0 -4px':'0 4px',scale:'.965'},
      {opacity:1,translate:'none',scale:'1'}],175)
  }
  bar.onmousedown=e=>e.preventDefault()
  document.addEventListener('keydown',e=>{
    if(bar.hidden || e.key!=='Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey ||
      e.isComposing || document.querySelector('dialog[open],:popover-open')) return
    const target=e.target as Node
    if(target!==document.body && !main.contains(target)) return
    // Avoid tabbing through the rest of a long document to reach the tools
    // for a selection that is already on screen.
    e.preventDefault()
    bar.querySelector<HTMLButtonElement>('.annotate')?.focus({preventScroll:true})
  })
  document.addEventListener('pointerup',e=>{
    if(article().contains(e.target as Node)) requestAnimationFrame(show)
  })
  document.addEventListener('keyup',e=>{if(e.shiftKey && e.key.startsWith('Arrow')) show()})
  document.addEventListener('pointerdown',e=>{if(!bar.contains(e.target as Node)) bar.hidden=true})
  main.addEventListener('scroll',()=>bar.hidden=true,true)
  document.addEventListener('selectionchange',()=>{
    if(getSelection()?.isCollapsed) bar.hidden=true
  })
  window.addEventListener('resize',()=>bar.hidden=true)
  main.addEventListener('click',e=>{
    if(linking || !getSelection()?.isCollapsed || (e.target as Element).closest('button,a,img,summary')) return
    const caret=document.caretPositionFromPoint(e.clientX,e.clientY)
    if(!caret) return
    for(const m of marks) {
      const r=anchored.get(m.id)
      if(!m.bookmark && r?.isPointInRange(caret.offsetNode,caret.offset) &&
        [...r.getClientRects()].some(b=>b.left<=e.clientX&&b.right>=e.clientX&&b.top<=e.clientY&&b.bottom>=e.clientY)){
        edit(m)
        return
      }
    }
  })
  // A queued close event could otherwise cancel the next translation.
  dialog.onbeforetoggle=event=>{
    if(event.newState==='closed') {
      operation++
      draft=undefined
    }
  }
  function jump(mark:Mark) {
    const range=anchored.get(mark.id)
    if(!range) {
      if(missing(mark)) edit(mark)
      else toast('原文已变化，保留了摘录，未能定位')
      return
    }
    unfold(range.startContainer.parentElement!)
    main.scrollTop+=range.getBoundingClientRect().top-main.getBoundingClientRect().top-main.clientHeight*.32
    const pulse=new Highlight(range)
    CSS.highlights.set('pulse',pulse)
    setTimeout(()=>{if(CSS.highlights.get('pulse')===pulse)CSS.highlights.delete('pulse')},1800)
  }
  function rename(from:string,to:string) {
    endLink()
    const move=relocated(from,to)
    path=move(path)
    if(draft) {
      draft.path=move(draft.path)
      const title=dialog.querySelector<HTMLElement>('.sheet-head small')!
      title.title=title.textContent=caption(draft)
    }
    if(waiting) {
      waiting.path=move(waiting.path)
      showNextOpen()
    }
    const updated=marks.map(m=>({...m,path:move(m.path)}))
    localStorage.setItem(key,JSON.stringify(updated))
    marks=updated
  }
  function set(p:string,on:boolean,sections:Heading[]=[]) {
    endLink()
    path=p
    enabled=on
    headings=sections
    pending=painted=undefined
    bar.hidden=true
    paint()
  }
  function restored(next:Mark[]) {
    endLink()
    marks=next
    painted=pending=undefined
    bar.hidden=true
    paint()
    onSave()
  }
  return {rename,set,paint,bookmark,edit,jump,restored,all:()=>marks,location,missing,relink,endLink,
    linking:()=>!!linking,editing,deferOpen}
}
