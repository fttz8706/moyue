import type {DocumentData} from '../native/shared'
import type {Mark} from './marks'
import {feedbackFor,feedbackText,fileLabels,isFeedback} from './note-library'
import {control,el} from './ui'
import {icon} from './icons'

export function feedbackPanel(actions:{
  active:()=>DocumentData|undefined, open:(path:string)=>Promise<void>, reload:()=>Promise<void>,
  marks:()=>Mark[], locate:(m:Mark)=>{start:number,section:string}|undefined,
  relink:(m:Mark)=>void, edit:(m:Mark)=>void
}) {
  const dialog=el('dialog')
  dialog.id='feedback'
  dialog.className='sheet'
  dialog.ariaLabel='核对反馈'
  document.body.append(dialog)
  const head=el('div','','sheet-head')
  const from=el('select')
  from.ariaLabel='选择要打开的反馈文档'
  head.append(icon('NotebookPen',18),el('strong','核对反馈'),from,control('X','关闭反馈',()=>dialog.close()))
  const body=el('div','','feedback-body')
  const left=el('div')
  const chapter=el('select')
  chapter.ariaLabel='按章节筛选反馈'
  const list=el('div','','feedback-list')
  left.append(chapter,list)
  const right=el('div','','feedback-result')
  const title=el('strong','复制预览')
  const preview=el('pre')
  preview.id='feedback-preview'
  preview.tabIndex=0
  preview.ariaLabel='将要复制的内容'
  right.append(title,preview)
  body.append(left,right)
  const foot=el('div','','sheet-actions')
  const status=el('span')
  status.role='status'
  status.id='feedback-status'
  const reload=el('button','重新核对')
  const copy=el('button','','primary')
  copy.id='copy-feedback'
  copy.setAttribute('aria-describedby',status.id)
  foot.append(status,reload,copy)
  dialog.append(head,body,foot)

  let path='',generation=0,stale=false
  const skipped=new Set<string>()
  function changed() {
    if(!dialog.open || !path) return
    generation++
    stale=true
    reload.hidden=false
    copy.disabled=true
    status.textContent='原文有变化，请重新核对'
    for(const b of list.querySelectorAll('button')) b.disabled=true
  }
  async function verify(id:number) {
    const current=actions.active()
    const file=await window.reader.peek(path).catch(()=>null)
    if(!dialog.open || id!==generation) return false
    if(!file || current!==actions.active() || current?.path!==path || current.text!==file.text) {
      changed()
      if(!file) status.textContent='暂时无法读取原文，已保留意见'
      return false
    }
    return true
  }
  function show(keep?:{path:string,chapter:string},failed=false) {
    const current=failed?'':actions.active()?.path || ''
    const paths=actions.marks().filter(isFeedback).map(m=>m.path)
    if(current) paths.unshift(current)
    const options=fileLabels(paths)
    from.replaceChildren()
    if(!current) from.append(new Option('选择一篇文档…',''))
    for(const [p,label] of options) from.append(new Option(label,p))
    from.disabled=options.size===0
    from.value=current
    path=current
    if(keep?.path!==current) skipped.clear()
    const {ready,pending}=feedbackFor(path,actions.marks(),actions.locate)
    const sections=[...new Set(ready.map(r=>r.section))]
    chapter.replaceChildren(new Option('全部章节 · '+ready.length+' 条可复制',''))
    for(const section of sections) chapter.append(new Option(section,section))
    if(keep?.path===current && keep.chapter) {
      if(!sections.includes(keep.chapter)) chapter.append(new Option(keep.chapter+'（已变动）',keep.chapter))
      chapter.value=keep.chapter
    }
    chapter.disabled=chapter.options.length<3 && !chapter.value
    stale=false
    reload.hidden=true
    function update() {
      const chosen=ready.filter(r=>(!chapter.value || chapter.value===r.section) && !skipped.has(r.mark.id))
      preview.textContent=feedbackText(path,chosen)
      preview.scrollTop=0
      title.textContent='复制预览 · '+chosen.length+' 条'
      copy.disabled=!chosen.length || stale
      copy.textContent='复制 '+chosen.length+' 条反馈'
      if(!stale) status.textContent=pending.length?pending.length+' 条原句待确认，未包含在内':'只复制预览里的内容'
    }
    const row=(mark:Mark,section?:string)=>{
      const item=el('div','',section?'feedback-item':'feedback-item unlinked')
      const label=el('label')
      const box=el('input')
      box.type='checkbox'
      box.disabled=!section
      box.checked=!!section && !skipped.has(mark.id)
      box.onchange=()=>{
        if(box.checked) skipped.delete(mark.id)
        else skipped.add(mark.id)
        update()
      }
      const text=el('span')
      text.append(el('small',section||'原句待确认'),el('strong',mark.note),el('span',mark.quote))
      label.title=mark.note+'\n'+mark.quote
      label.append(box,text)
      item.append(label)
      if(!section) {
        const link=el('button','重新关联')
        link.ariaDescription='原句待确认，当前文档中无法可靠定位，未加入复制预览。'+mark.note
        link.onclick=()=>{dialog.close();actions.relink(mark)}
        item.append(link)
      } else {
        const edit=control('Pencil','编辑批注',()=>{dialog.close();actions.edit(mark)})
        edit.ariaDescription=section+'，'+mark.note
        item.append(edit)
      }
      return item
    }
    function render() {
      list.replaceChildren()
      for(const {mark,section} of ready) if(!chapter.value || section===chapter.value) list.append(row(mark,section))
      if(!chapter.value) for(const mark of pending) list.append(row(mark))
      if(!list.childElementCount) list.append(el('p',!path && paths.length?'请先选择要核对的文档':'在批注里勾选「加入反馈」，就会出现在这里。'))
      update()
    }
    chapter.onchange=render
    render()
    if(!dialog.open) dialog.showModal()
    if(path) {
      const id=++generation
      void verify(id)
    }
    if(!current) from.focus()
    else if(!chapter.disabled) chapter.focus()
    else (list.querySelector<HTMLInputElement>('input:enabled') || preview).focus()
  }
  async function select(path:string,refresh=false) {
    const keep=refresh?{path,chapter:chapter.value}:undefined
    dialog.close()
    const id=++generation
    if(refresh) await actions.reload()
    else await actions.open(path)
    if(id!==generation || document.querySelector('dialog[open]')) return
    const failed=actions.active()?.path!==path
    show(keep,failed)
    if(failed) status.textContent='未能打开所选文件，已保留意见'
  }
  from.onchange=()=>{if(from.value) void select(from.value)}
  reload.onclick=()=>void select(path,true)
  copy.onclick=async()=>{
    if(!path || stale || !preview.textContent) return
    const id=++generation,text=preview.textContent
    copy.disabled=true
    if(!await verify(id)) return
    if(text!==preview.textContent) {copy.disabled=!preview.textContent;return}
    const count=copy.textContent
    const ok=await window.reader.write(text)
    if(!dialog.open || id!==generation) return
    status.textContent=ok?'已'+count:'复制失败，请重试或手动选取预览'
    copy.disabled=!preview.textContent
    if(!ok) {
      preview.focus()
      getSelection()?.selectAllChildren(preview)
    }
  }
  dialog.onclose=()=>{
    if(dialog.open) return
    list.replaceChildren()
    preview.textContent=''
    chapter.onchange=null
  }
  return {show,changed}
}
