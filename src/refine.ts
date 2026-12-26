import {icon} from './icons'
import {$,el,control,read} from './ui'
import {noFilters,labels,colors,filterMarks,fileLabels,notesMarkdown} from './note-library'
import type {Mark} from './marks'
import {prefs} from './appearance'

type Mode='quick'|'global'|'stars'|'notes'
type Query={term:string,mode:'quick'|'global',allWords:boolean}
const historyKey='moyue.queries'
function field(id:string,label:string,values:[string,string][],value:string,change:(s:string)=>void) {
  const wrapper=el('label','','criterion'),select=el('select')
  select.ariaLabel=label
  select.id=id
  for(const [v,name] of values) select.append(new Option(name,v))
  select.value=value
  const title=el('span')
  const update=()=>{
    title.textContent=select.selectedOptions[0]?.text??''
    wrapper.title=select.value?label+' · '+title.textContent:label
    wrapper.classList.toggle('active',!!select.value)
  }
  select.onchange=()=>{update();change(select.value)}
  update()
  wrapper.append(select,title,icon('ChevronDown',13))
  return wrapper
}

export function refine(actions:{
  scopes:()=>string[],marks:()=>Mark[],refresh:()=>void
},input:HTMLInputElement) {
  const controls=$('#refine'),history=$('#recent-queries'),hints=$('#hints')
  let filters={...noFilters}
  let scope='',allWords=false,mode:Mode='quick'
  let generation=0
  function notes() {
    const names=fileLabels(actions.marks().map(m=>m.path))
    const redraw=()=>{controls.replaceChildren();notes();actions.refresh()}
    const type=field('mark-kind','记录类型',[['','全部类型'],['highlight','高亮'],['bookmark','书签'],['note','有笔记']],filters.kind,v=>{
      filters.kind=v
      if(v==='bookmark' && filters.color){filters.color='';redraw()}
      else actions.refresh()
    })
    const file=field('mark-file','来源文档',[['','所有文档'],...[...names]],filters.file,v=>{filters.file=v;actions.refresh()})
    const color=field('mark-color','高亮颜色',[['','所有颜色'],...colors.map((v,i):[string,string]=>[v,labels[i]])],filters.color,v=>{
      filters.color=v
      color.dataset.color=v
      if(v && filters.kind==='bookmark'){filters.kind='';redraw()}
      else actions.refresh()
    })
    color.dataset.color=filters.color
    const date=field('mark-date','最后更新日期',[['','所有日期'],['1','今天'],['7','近 7 天'],['30','近 30 天'],['day','指定日期'],['undated','无日期']],filters.date,v=>{
      const custom=v==='day'||filters.date==='day'
      filters.date=v
      if(custom) redraw()
      else actions.refresh()
    })
    file.classList.add('scope')
    file.prepend(icon('FileText',14))
    controls.append(file,type,color,date)
    const reset=control('ListRestart','重置批注筛选',()=>{filters={...noFilters};input.value='';redraw();input.focus()})
    reset.id='mark-reset'
    if(filters.date==='day') {
      const day=el('input')
      day.type='date'
      day.id='mark-day'
      day.ariaLabel='选择日期'
      day.value=filters.day
      day.onchange=()=>{filters.day=day.value;actions.refresh()}
      controls.append(day)
    }
    controls.append(reset)
  }
  function show(next:Mode,initial=false) {
    mode=next
    controls.replaceChildren()
    controls.hidden=mode==='stars'
    if(initial) {scope='';allWords=false;filters={...noFilters}}
    if(mode==='notes') return notes()
    if(mode==='stars') return
    const paths=actions.scopes()
    if(!paths.includes(scope)) scope=''
    const names=fileLabels(paths)
    const root=field('search-scope','搜索范围',[['','全部位置'],...[...names]],scope,v=>{scope=v;input.focus();actions.refresh()})
    root.classList.add('scope')
    root.prepend(icon('Folder',15))
    controls.append(root)
    if(mode==='global') {
      const option=field('match-method','匹配方式',[['','连续短语'],['all','全部关键词']],allWords?'all':'',v=>{
        allWords=!!v
        input.focus()
        actions.refresh()
      })
      controls.append(option)
    } else controls.append(el('small','支持拼音首字母，空格分隔关键词'))
  }
  function save(query:string) {
    if(!prefs.history || !query || mode!=='quick' && mode!=='global') return
    const saved=read<Query[]>(historyKey,[])
    const record={mode,term:query,allWords:mode==='global'&&allWords}
    const items=[record,...saved.filter(h=>h.mode!==mode||h.term!==query)]
    try {localStorage.setItem(historyKey,JSON.stringify(items.slice(0,12)))} catch { /* Reading still works. */ }
  }
  function showRecent() {
    const saved=prefs.history && !input.value.trim() && (mode==='quick'||mode==='global')
      ?read<Query[]>(historyKey,[]).filter(h=>h.mode===mode).slice(0,6):[]
    history.hidden=!saved.length
    history.replaceChildren()
    if(!saved.length) return
    const chips=el('div')
    for(const item of saved) {
      const b=el('button',item.term)
      b.title=item.term+(item.allWords?' · 全部关键词':'')
      b.onclick=()=>{
        allWords=item.allWords
        input.value=item.term
        show(mode)
        input.focus()
        actions.refresh()
      }
      chips.append(b)
    }
    const clear=control('Trash2','清空全部搜索记录',()=>{
      localStorage.removeItem(historyKey)
      showRecent()
      input.focus()
    })
    history.append(icon('History',14),chips,clear)
  }
  function noteTools(marks:Mark[]) {
    const id=++generation
    const label=el('span','↑ ↓ 选择　 ↵ 回到原文')
    const button=el('button','导出 Markdown')
    button.id='export-notes'
    button.title='导出当前筛选的 '+marks.length+' 条记录'
    button.prepend(icon('FileDown',15))
    button.disabled=!marks.length
    button.onclick=async()=>{
      button.disabled=true
      const result=await window.reader.exportNotes(notesMarkdown(marks))
      if(id!==generation) return
      button.disabled=false
      if(result) label.textContent=result
    }
    hints.replaceChildren(label,button)
  }
  return {show,save,showRecent,noteTools,
    options:()=>({scope,allWords:mode==='global'&&allWords}),
    matching:(term:string)=>filterMarks(actions.marks(),term,filters)}
}
