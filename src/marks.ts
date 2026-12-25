import { $,el,control,nameOf,read } from './ui'
import {icon} from './icons'
import {marker,placeSelection} from './selection'
import {reveal} from './motion'
import {unfold} from './reading'

export type Mark = {id:string,path:string,quote:string,start:number,color:string,note:string,bookmark:boolean,context:string}
const colors=['jade','honey','rose','sky']
const labels=['青绿','杏黄','桃粉','天蓝']
const key='moyue.annotations'
function indexed(article:HTMLElement) {
  const nodes:{node:Text,at:number}[]=[]
  const walker=document.createTreeWalker(article,NodeFilter.SHOW_TEXT)
  let text='',node:Node|null
  while((node=walker.nextNode())) {
    if(!node.nodeValue || node.parentElement?.closest('button,.code-head,.katex-mathml')) continue
    nodes.push({node:node as Text,at:text.length})
    text+=node.nodeValue
  }
  function capture(range:Range) {
    const selected=nodes.filter(n=>range.intersectsNode(n.node))
    const first=selected[0],last=selected.at(-1)
    if(!first || !last) return
    const start=first.at+(range.startContainer===first.node?range.startOffset:0)
    const end=last.at+(range.endContainer===last.node?range.endOffset:last.node.length)
    return {start,quote:text.slice(start,end),context:text.slice(Math.max(0,start-32),start)}
  }
  function find(m:Mark) {
    let pos=text.indexOf(m.quote),start=-1,best=Infinity
    if(!m.quote) return
    while(pos>=0) {
      const cost=Math.abs(pos-m.start)+(m.context && !text.slice(Math.max(0,pos-32),pos).endsWith(m.context)?text.length+1:0)
      if(cost<best){start=pos;best=cost}
      if(cost===0) break
      pos=text.indexOf(m.quote,pos+1)
    }
    if(start<0) return
    const end=start+m.quote.length
    const a=nodes.findLast(n=>n.at<=start)!,b=nodes.findLast(n=>n.at<end)!
    const r=new Range()
    r.setStart(a.node,start-a.at);r.setEnd(b.node,end-b.at)
    return r
  }
  return {capture,find}
}
export function annotations(main:HTMLElement,article:HTMLElement,toast:(s:string)=>void,onSave:()=>void) {
  const bar=$('#selection')
  const dialog=$<HTMLDialogElement>('#note')
  let marks=read<Mark[]>(key,[])
  let path='',enabled=false
  let pending:Range|undefined
  let operation=0
  const anchored=new Map<string,Range>()
  function paint() {
    anchored.clear()
    colors.forEach(c=>CSS.highlights.delete(c))
    if(!enabled) return
    const local=marks.filter(m=>m.path===path)
    if(!local.length) return
    const index=indexed(article)
    for(const m of local) {
      const r=index.find(m)
      if(!r) continue
      anchored.set(m.id,r)
      if(m.bookmark) continue
      if(!CSS.highlights.has(m.color)) CSS.highlights.set(m.color,new Highlight())
      CSS.highlights.get(m.color)!.add(r)
    }
  }
  function store(m:Mark,remove=false) {
    const next=marks.filter(x=>x.id!==m.id)
    if(!remove) next.unshift(m)
    try {localStorage.setItem(key,JSON.stringify(next))}
    catch {toast('本机存储空间不足，未保存');return}
    marks=next
    onSave()
    paint()
    dialog.close()
    getSelection()?.removeAllRanges()
    bar.hidden=true
    toast(remove?'已移除':m.bookmark?'书签已保存':m.note?'批注已保存':'已高亮，可在「批注」中查看')
  }
  function create(bookmark=false,range=pending) {
    if(!range || !article.contains(range.commonAncestorContainer)) return
    const result=indexed(article).capture(range)
    if(!result?.quote.trim()) return
    if(bookmark) result.quote=result.quote.slice(0,145)
    if(result.quote.length>15000){toast('请选择较短的段落');return}
    return {...result,id:crypto.randomUUID(),color:'jade',bookmark,note:'',path}
  }
  function bookmark() {
    if(!enabled) return toast('请切换回排版阅读')
    let range=bar.hidden ? undefined : pending
    if(!range) {
      const bounds=main.getBoundingClientRect()
      const block=[...article.querySelectorAll('p,li,pre,h1,h2,h3,h4,h5,h6,td')].find(node=>{
        const rect=node.getBoundingClientRect()
        return rect.bottom>bounds.top+32 && rect.top<bounds.bottom && node.textContent?.trim()
      })
      if(block) {range=new Range();range.selectNodeContents(block)}
    }
    const m=create(true,range)
    if(!m) return toast('请先选中要添加书签的文字')
    store(m)
  }
  function sheet(title:string,m:Mark,kind:'note'|'translation'='note') {
    bar.hidden=true
    dialog.dataset.kind=kind
    dialog.dataset.color=m.bookmark?'':m.color
    dialog.ariaLabel=title
    const head=el('div','','sheet-head')
    const badge=el('span','','note-badge')
    badge.append(icon(kind==='translation'?'Languages':m.bookmark?'Bookmark':'NotebookPen',17))
    const name=el('small',nameOf(m.path))
    name.title=name.textContent || ''
    head.append(badge,el('strong',title),name,control('X','关闭',()=>dialog.close(),16))
    const excerpt=el('blockquote',m.quote)
    excerpt.dir='auto'
    dialog.replaceChildren(head,excerpt)
  }
  function edit(mark:Mark) {
    const m={...mark}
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
    save.onclick=()=>store({...m,note:input.value.trim()})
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
    dialog.append(input,tools)
    dialog.showModal()
    input.focus()
    input.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing) save.click()}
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
  function show() {
    const sel=getSelection()
    if(!enabled || !sel?.rangeCount || sel.isCollapsed || !article.contains(sel.anchorNode) || !article.contains(sel.focusNode)) {
      bar.hidden=true
      return
    }
    pending=sel.getRangeAt(0).cloneRange()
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
      control('Copy','复制选文',()=>{window.reader.write(sel.toString());bar.hidden=true;toast('选文已复制')},16))
    placeSelection(bar,pending,main)
    if(!bar.hidden) reveal(bar,[{opacity:0,translate:bar.dataset.side==='below'?'0 -4px':'0 4px',scale:'.965'},
      {opacity:1,translate:'none',scale:'1'}],175)
  }
  bar.onmousedown=e=>e.preventDefault()
  document.addEventListener('pointerup',e=>{
    if(article.contains(e.target as Node)) requestAnimationFrame(show)
  })
  document.addEventListener('keyup',e=>{if(e.shiftKey && e.key.startsWith('Arrow')) show()})
  document.addEventListener('pointerdown',e=>{if(!bar.contains(e.target as Node)) bar.hidden=true})
  main.addEventListener('scroll',()=>bar.hidden=true,true)
  document.addEventListener('selectionchange',()=>{
    if(getSelection()?.isCollapsed) bar.hidden=true
  })
  window.addEventListener('resize',()=>bar.hidden=true)
  article.addEventListener('click',e=>{
    if(!getSelection()?.isCollapsed || (e.target as Element).closest('button,a,img,summary')) return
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
  dialog.onclose=()=>operation++
  function jump(mark:Mark) {
    const range=anchored.get(mark.id)
    if(!range) return toast('原文已变化，保留了摘录，未能定位')
    unfold(range.startContainer.parentElement!)
    main.scrollTop+=range.getBoundingClientRect().top-main.getBoundingClientRect().top-main.clientHeight*.32
    const pulse=new Highlight(range)
    CSS.highlights.set('pulse',pulse)
    setTimeout(()=>{if(CSS.highlights.get('pulse')===pulse)CSS.highlights.delete('pulse')},1800)
  }
  return {set(p:string,on:boolean){path=p;enabled=on;pending=undefined;bar.hidden=true;paint()},paint,bookmark,edit,jump,all:()=>marks}
}
