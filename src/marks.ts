import {t,isEnglish,locale} from '../shared/i18n'
import {relocated} from '../native/paths'
import { $,el,control,nameOf,read } from './ui'
import {icon} from './icons'
import {marker,placeSelection} from './selection'
import {reveal} from './motion'
import {unfold} from './reading'
import type {TextIndex} from './text-index'
import {colors,labels} from './note-library'

export type Mark = {id:string,path:string,quote:string,start:number,color:string,note:string,bookmark:boolean,context:string,updated?:number}
const key='moyue.annotations'
export function annotations(main:HTMLElement,article:()=>HTMLElement,indexed:()=>TextIndex,toast:(s:string)=>void,onSave:()=>void) {
  const bar=$('#selection')
  const dialog=$<HTMLDialogElement>('#note')
  let marks=read<Mark[]>(key,[])
  let path='',enabled=false
  let pending:Range|undefined
  let operation=0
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
  function store(m:Mark,remove=false) {
    const next=marks.filter(x=>x.id!==m.id)
    if(!remove) next.unshift({...m,updated:Date.now()})
    try {localStorage.setItem(key,JSON.stringify(next))}
    catch {toast(t('本机存储空间不足，未保存'));return}
    marks=next
    onSave()
    update(m,remove)
    dialog.close()
    getSelection()?.removeAllRanges()
    bar.hidden=true
    toast(remove?t('已移除'):m.bookmark?t('书签已保存'):m.note?t('批注已保存'):t('已高亮，可在「批注」中查看'))
  }
  function create(bookmark=false,range=pending) {
    if(!range || !article().contains(range.commonAncestorContainer)) return
    const result=indexed().capture(range)
    if(!result?.quote.trim()) return
    if(bookmark) result.quote=result.quote.slice(0,145)
    if(result.quote.length>15000){toast(t('请选择较短的段落'));return}
    return {...result,id:crypto.randomUUID(),color:'jade',bookmark,note:'',path}
  }
  function bookmark() {
    if(!enabled) return toast(t('请切换回排版阅读'))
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
    if(!m) return toast(t('请先选中要添加书签的文字'))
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
    head.append(badge,el('strong',title),name,control('X',t('关闭'),()=>dialog.close(),16))
    const excerpt=el('blockquote',m.quote)
    excerpt.dir='auto'
    dialog.replaceChildren(head,excerpt)
  }
  function edit(mark:Mark) {
    const m={...mark}
    const existing=marks.some(n=>n.id===m.id)
    sheet(m.bookmark?t('编辑书签'):existing?t('高亮与批注'):t('写批注'),m)
    const input=el('textarea')
    input.placeholder=t('记下你的想法…')
    input.ariaLabel=t('批注内容')
    input.maxLength=10000
    input.value=m.note
    input.autofocus=true
    input.dir='auto'
    const tools=el('div','','sheet-actions')
    const save=el('button',t('保存'),'primary')
    save.append(el('kbd','⌘ ↵'))
    save.title=t('保存批注  ⌘ Enter')
    save.onclick=()=>store({...m,note:input.value.trim()})
    if(!m.bookmark) {
      const choices=el('div','','note-colors')
      choices.role='group'
      choices.ariaLabel=t('高亮颜色')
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
    if(existing) {
      const remove=control('Trash2',t('删除'),()=>store(m,true),16)
      remove.className='delete-note'
      tools.append(remove)
    }
    const cancel=el('button',t('取消'),'cancel')
    cancel.onclick=()=>dialog.close()
    tools.append(cancel,save)
    dialog.append(input,tools)
    dialog.showModal()
    input.focus()
    input.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing) save.click()}
  }
  function translate(m:Mark) {
    sheet(t('中英对照'),m,'translation')
    const local=el('button',t('本机翻译'),'primary')
    const online=el('button',t('发送选段并翻译'))
    const direction=el('button')
    let lang:'zh'|'en'=/[\u4e00-\u9fa5]/.test(m.quote)?'en':'zh'
    const update=()=>direction.textContent=lang==='zh'?t('英 → 中'):t('中 → 英')
    direction.onclick=()=>{lang=lang==='zh'?'en':'zh';update()}
    update()
    const message=el('div','','translation')
    const note=el('small',t('本机翻译使用已安装的 Ollama 模型。在线翻译会将上方选段发送给 MyMemory。'))
    const over=new TextEncoder().encode(m.quote).length>500
    if(over) note.textContent+=t(' 在线翻译限 500 字节，请缩短选段。')
    online.disabled=over
    async function run(onDevice:boolean) {
      const id=++operation
      message.textContent=t('正在翻译…')
      local.disabled=online.disabled=direction.disabled=true
      const text=await window.reader.translate(m.quote,lang,onDevice)
      if(operation!==id) return
      message.textContent=text || (onDevice?t('请先启动 Ollama 并安装支持中英文的本地模型。选段上限为 6,000 字。'):t('在线服务暂时不可用，或已达到额度上限。'))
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
    if(!enabled || !sel?.rangeCount || sel.isCollapsed || !article().contains(sel.anchorNode) || !article().contains(sel.focusNode)) {
      bar.hidden=true
      return
    }
    pending=sel.getRangeAt(0).cloneRange()
    const pens=el('div','','pens')
    pens.role='group'
    pens.ariaLabel=t('高亮颜色')
    colors.forEach((c,i)=>{
      const b=marker(c,labels[i]+(isEnglish()?' ':'')+t('高亮'))
      b.onclick=()=>{const m=create();if(m)store({...m,color:c})}
      pens.append(b)
    })
    const write=control('NotebookPen',t('写批注'),()=>{const m=create();if(m) edit(m)},16)
    write.append(t('批注'))
    write.className='annotate'
    bar.replaceChildren(pens,el('span','','divider'),write,
      control('BookmarkPlus',t('添加书签'),bookmark,17),control('Languages',t('中英对照'),()=>{const m=create();if(m)translate(m)},18),
      control('Copy',t('复制选文'),()=>{window.reader.write(sel.toString());bar.hidden=true;toast(t('选文已复制'))},16))
    if(locale.textServices) bar.insertBefore(control('BookOpen',t('查询所选文字'),()=>{window.reader.lookUp();bar.hidden=true},16),bar.lastChild)
    placeSelection(bar,pending,main)
    if(!bar.hidden) reveal(bar,[{opacity:0,translate:bar.dataset.side==='below'?'0 -4px':'0 4px',scale:'.965'},
      {opacity:1,translate:'none',scale:'1'}],175)
  }
  bar.onmousedown=e=>e.preventDefault()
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
    if(!range) return toast(t('原文已变化，保留了摘录，未能定位'))
    unfold(range.startContainer.parentElement!)
    main.scrollTop+=range.getBoundingClientRect().top-main.getBoundingClientRect().top-main.clientHeight*.32
    const pulse=new Highlight(range)
    CSS.highlights.set('pulse',pulse)
    setTimeout(()=>{if(CSS.highlights.get('pulse')===pulse)CSS.highlights.delete('pulse')},1800)
  }
  function rename(from:string,to:string) {
    const move=relocated(from,to)
    path=move(path)
    const updated=marks.map(m=>({...m,path:move(m.path)}))
    localStorage.setItem(key,JSON.stringify(updated))
    marks=updated
  }
  return {rename,set(p:string,on:boolean){path=p;enabled=on;pending=undefined;painted=undefined;bar.hidden=true;paint()},paint,bookmark,edit,jump,all:()=>marks}
}
