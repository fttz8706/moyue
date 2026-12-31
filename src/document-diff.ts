import type {DocumentData} from '../native/shared'
import {typeOfChange} from './block-diff'
import {compareSources,lineDetails,sourceRows,type SourceDiff} from './source-diff'
import {fileFolders} from './note-library'
import {el,control} from './ui'
import {icon} from './icons'
import './document-diff.css'

type Filter='全部'|ReturnType<typeof typeOfChange>
const humanSpace=(text:string)=>text.replaceAll(' ','·').replaceAll('\t','→   ').replaceAll('　','□')

// A minified block can be the entire document. Start at the first difference
// and let the reader page through the rest without laying out megabytes of text.
function longLine(cell:HTMLElement,text:string,other:string,spaces:boolean) {
  const size=4096
  let offset=0
  while(offset<text.length && text[offset]===other[offset]) offset++
  const count=Math.ceil(text.length/size)
  let page=Math.min(count-1,Math.floor(offset/size))
  const controls=el('div','','diff-fragments'),where=el('span'),value=el('span')
  const previous=control('ChevronLeft','上一段原文',()=>show(page-1))
  const next=control('ChevronRight','下一段原文',()=>show(page+1))
  controls.append(previous,where,next)
  const start=(index:number)=>{
    const at=index*size
    return /[\uDC00-\uDFFF]/.test(text[at]??'')?at-1:at
  }
  function show(index:number) {
    page=index
    previous.disabled=page===0
    next.disabled=page===count-1
    where.textContent='长行片段 '+(index+1)+' / '+count
    const part=text.slice(start(page),start(page+1))
    value.textContent=spaces?humanSpace(part):part
  }
  show(page)
  cell.append(controls,value)
}

export function documentDiff(main:DocumentData,reference:DocumentData,
  pending:{main:boolean,reference:boolean},closed:()=>void) {
  // Freeze names and contents even when a watched parent folder moves.
  const initial={...main}
  let left=initial,right={...reference}
  let data:SourceDiff,filter:Filter='全部',at=0,page=0,spaces=false
  let changes:SourceDiff['changes']=[]
  const dialog=el('dialog','','sheet')
  dialog.id='document-diff'
  dialog.ariaLabel='文档差异对比'
  const head=el('div','','diff-head')
  const pick=el('button')
  pick.id='diff-pick'
  pick.title='选择另一份文件与主文对比'
  pick.append(icon('FolderOpen',15),'另选文档…')
  head.append(icon('FileDiff',19),el('strong','文档对比'),el('small','按原文逐行'),pick,
    control('X','关闭文档对比',()=>dialog.close(),17))
  const sides=el('div','','diff-sides')
  const reverse=control('ArrowLeftRight','调换对比方向',()=>{
    const previous=left
    left=right
    right=previous
    compare()
    reverse.focus()
  })
  reverse.id='diff-swap'
  const toolbar=el('div','','diff-tools')
  const filters=el('div','','diff-filters')
  filters.role='group'
  filters.ariaLabel='按变化类型筛选'
  const current=el('output')
  current.id='diff-index'
  const prev=control('ChevronLeft','上一处差异  ←',()=>go(at-1))
  const next=control('ChevronRight','下一处差异  →',()=>go(at+1))
  prev.id='diff-prev'
  next.id='diff-next'
  toolbar.append(filters,prev,current,next)
  const alert=el('div','','diff-alert')
  alert.role='status'
  const region=el('div','','diff-content')
  region.id='diff-content'
  region.role='region'
  region.ariaLabel='原文差异'
  region.tabIndex=0
  const bottom=el('div','','diff-bottom')
  const info=el('span')
  const whitespace=el('button','显示空白')
  whitespace.ariaPressed='false'
  whitespace.title='用标记显示空格和制表符'
  whitespace.onclick=()=>{spaces=!spaces;whitespace.ariaPressed=String(spaces);render()}
  const chunks=el('div','','diff-fragments')
  const up=control('ChevronUp','上一组原文行',()=>{page--;render()})
  const down=control('ChevronDown','下一组原文行',()=>{page++;render()})
  const part=el('span')
  chunks.append(up,part,down)
  bottom.append(info,chunks,whitespace)
  dialog.append(head,sides,toolbar,alert,region,bottom)
  document.body.append(dialog)
  const types:Filter[]=['全部','修改','新增','删除']
  const options=types.map(type=>{
    const button=el('button')
    button.dataset.filter=type
    button.onclick=()=>select(type)
    filters.append(button)
    return button
  })
  function select(type:Filter) {
    filter=type
    for(const b of options) b.ariaPressed=String(b.dataset.filter===filter)
    changes=filter==='全部'?data.changes:data.changes.filter(c=>typeOfChange(c)===filter)
    go(0)
  }
  function go(index:number) {
    if(!changes.length) return
    at=(index+changes.length)%changes.length
    page=0
    render()
  }
  function render() {
    const change=changes[at]
    if(!change) return
    current.textContent=(at+1)+' / '+changes.length
    prev.disabled=next.disabled=changes.length<2
    const type=typeOfChange(change)
    const {rows,pages}=sourceRows(data,change,page)
    chunks.hidden=pages<2
    up.disabled=page===0
    down.disabled=page+1===pages
    part.textContent=(page+1)+' / '+pages+' 页'
    const lines=(from:number,to:number)=>from===to?'—':from+1===to?String(to):(from+1)+'–'+to
    const before=lines(change.oldStart,change.oldEnd),after=lines(change.start,change.end)
    const range=before===after || before==='—'?after:after==='—'?before:before+' → '+after
    info.textContent=type+'　第 '+range+' 行'
    region.ariaLabel='第 '+(at+1)+' 处'+type+'，共 '+changes.length+' 处'
    const fragment=document.createDocumentFragment()
    for(const row of rows) {
      const line=el('div','','diff-row')
      const a=row.before===undefined?'':data.before[row.before]
      const b=row.after===undefined?'':data.after[row.after]
      const runs=!row.context && change.oldEnd-change.oldStart===change.end-change.start?lineDetails(a,b):undefined
      for(const side of ['before','after'] as const) {
        const i=row[side]
        const cell=el('div','','diff-cell')
        line.append(cell)
        if(i===undefined) {cell.classList.add('gap');continue}
        if(!row.context) cell.classList.add(side)
        const text=data[side][i]
        const number=el('span',String(i+1),'diff-number')
        number.title='第 '+(i+1)+' 行'
        const value=el('div','','diff-value')
        value.dir='auto'
        if(!text) value.append(el('span',i===data[side].length-1?'末尾换行':'空行','diff-blank'))
        else if(text.length>4096) longLine(value,text,side==='before'?b:a,spaces)
        else if(runs) {
          for(const run of runs) if(run[side]) {
            const part=spaces?humanSpace(run[side]):run[side]
            value.append(run.before===run.after?document.createTextNode(part):el('mark',part))
          }
        } else value.textContent=spaces?humanSpace(text):text
        cell.append(number,value)
      }
      fragment.append(line)
    }
    region.replaceChildren(fragment)
    region.scrollTop=0
    requestAnimationFrame(()=>{
      if(!dialog.open) return
      const first=region.querySelector<HTMLElement>('.before,.after')
      if(!first) return
      const y=first.getBoundingClientRect().top-region.getBoundingClientRect().top
      if(y+first.offsetHeight>region.clientHeight-12)
        region.scrollTop=Math.max(0,y-Math.max(0,(region.clientHeight-first.offsetHeight)/2))
    })
  }
  function notice(error='') {
    const hints=[error,pending.main || pending.reference?'文档有更新，当前对比仍使用打开时的内容。':'',
      data?.grouped?'重复行较多，部分差异已合并。':''].filter(Boolean)
    alert.textContent=hints.join(' ')
    alert.hidden=!hints.length
  }
  function compare() {
    const folders=fileFolders([left.path,right.path])
    const label=(doc:DocumentData,name:string)=>{
      const title=el('div')
      const folder=folders.get(doc.path)
      title.title=doc.path
      title.append(el('small',name),el('bdi',folder?folder+' / '+doc.name:doc.name))
      return title
    }
    sides.replaceChildren(label(left,'对比前'),reverse,label(right,'对比后'))
    toolbar.hidden=bottom.hidden=true
    region.replaceChildren()
    region.ariaLabel='原文差异'
    try {data=compareSources(left.text,right.text)}
    catch(error) {
      changes=[]
      data={before:[],after:[],changes:[],grouped:false}
      const empty=el('div','','diff-empty')
      empty.append(icon('Info',26),el('strong',error instanceof Error?error.message:'无法对比这两份文档'))
      region.append(empty)
      notice()
      return
    }
    notice()
    dialog.classList.toggle('compact',data.changes.every(c=>Math.max(c.oldEnd-c.oldStart,c.end-c.start)<=3))
    if(!data.changes.length) {
      changes=[]
      const equal=el('div','','diff-empty')
      equal.append(icon('Check',28),el('strong','两份文档内容相同'),el('span','已忽略换行符格式的差异。'))
      region.append(equal)
      return
    }
    toolbar.hidden=bottom.hidden=false
    options.forEach((button,i)=>{
      const type=types[i]
      const n=type==='全部'?data.changes.length:data.changes.filter(c=>typeOfChange(c)===type).length
      button.disabled=!n
      button.replaceChildren(type,el('span',String(n)))
    })
    select('全部')
  }
  pick.onclick=async()=>{
    pick.disabled=true
    const result=await window.reader.readComparison().catch(()=>({error:'无法读取对比文档'}))
    pick.disabled=false
    if(!dialog.open) return
    if(!result) {pick.focus();return}
    if('error' in result) {notice(result.error);pick.focus();return}
    left=initial
    right={...result}
    pending.reference=false
    compare()
    region.focus()
  }
  dialog.onkeydown=event=>{
    if(event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !changes.length) return
    switch(event.key) {
      case 'ArrowLeft':go(at-1);break
      case 'ArrowRight':go(at+1);break
      case 'Home':go(0);break
      case 'End':go(changes.length-1);break
      default:return
    }
    event.preventDefault()
  }
  dialog.onclose=()=>{dialog.remove();closed()}
  compare()
  dialog.showModal()
  region.focus({preventScroll:true})
  return (path:string)=>{
    const matches=(doc:DocumentData)=>doc.path===path || doc.path.startsWith(path+'/')
    const other=left===initial?right:left
    if(matches(initial)) pending.main=true
    if(matches(other)) pending.reference=true
    if(pending.main || pending.reference) notice()
  }
}
