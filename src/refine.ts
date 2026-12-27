import {t,isEnglish,itemCount} from '../shared/i18n'
import {icon} from './icons'
import {$,el,control,read} from './ui'
import {noFilters,labels,colors,filterMarks,fileLabels,notesMarkdown} from './note-library'
import type {Mark} from './marks'
import {prefs} from './appearance'

type Mode='quick'|'global'|'stars'|'notes'
type Query={term:string,mode:'quick'|'global',allWords:boolean,matchCase?:boolean,wholeWord?:boolean}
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
  let scope='',allWords=false,matchCase=false,wholeWord=false,mode:Mode='quick'
  let generation=0
  function notes() {
    const names=fileLabels(actions.marks().map(m=>m.path))
    const redraw=()=>{controls.replaceChildren();notes();actions.refresh()}
    const type=field('mark-kind',t('记录类型'),[['',t('全部类型')],['highlight',t('高亮')],['bookmark',t('书签')],['note',t('有笔记')]],filters.kind,v=>{
      filters.kind=v
      if(v==='bookmark' && filters.color){filters.color='';redraw()}
      else actions.refresh()
    })
    const file=field('mark-file',t('来源文档'),[['',t('所有文档')],...[...names]],filters.file,v=>{filters.file=v;actions.refresh()})
    const color=field('mark-color',t('高亮颜色'),[['',t('所有颜色')],...colors.map((v,i):[string,string]=>[v,labels[i]])],filters.color,v=>{
      filters.color=v
      color.dataset.color=v
      if(v && filters.kind==='bookmark'){filters.kind='';redraw()}
      else actions.refresh()
    })
    color.dataset.color=filters.color
    const date=field('mark-date',t('最后更新日期'),[['',t('所有日期')],['1',t('今天')],['7',t('近 7 天')],['30',t('近 30 天')],['day',t('指定日期')],['undated',t('无日期')]],filters.date,v=>{
      const custom=v==='day'||filters.date==='day'
      filters.date=v
      if(custom) redraw()
      else actions.refresh()
    })
    file.classList.add('scope')
    file.prepend(icon('FileText',14))
    controls.append(file,type,color,date)
    const reset=control('ListRestart',t('重置批注筛选'),()=>{filters={...noFilters};input.value='';redraw();input.focus()})
    reset.id='mark-reset'
    if(filters.date==='day') {
      const day=el('input')
      day.type='date'
      day.id='mark-day'
      day.ariaLabel=t('选择日期')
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
    if(initial) {scope='';allWords=matchCase=wholeWord=false;filters={...noFilters}}
    if(mode==='notes') return notes()
    if(mode==='stars') return
    const paths=actions.scopes()
    if(!paths.includes(scope)) scope=''
    const names=fileLabels(paths)
    const root=field('search-scope',t('搜索范围'),[['',t('全部位置')],...[...names]],scope,v=>{scope=v;input.focus();actions.refresh()})
    root.classList.add('scope')
    root.prepend(icon('Folder',15))
    controls.append(root)
    if(mode==='global') {
      const option=field('match-method',t('匹配方式'),[['',t('连续短语')],['all',t('全部关键词')]],allWords?'all':'',v=>{
        allWords=!!v
        input.focus()
        actions.refresh()
      })
      const match=control('CaseSensitive',t('区分大小写'),()=>{matchCase=!matchCase;update()},17)
      const whole=control('WholeWord',t('整词匹配'),()=>{wholeWord=!wholeWord;update()},17)
      match.id='search-case'
      whole.id='search-whole-word'
      const refreshButtons=()=>{
        match.ariaPressed=String(matchCase)
        whole.ariaPressed=String(wholeWord)
      }
      function update() {refreshButtons();input.focus();actions.refresh()}
      refreshButtons()
      controls.append(option,match,whole)
    } else controls.append(el('small',t('支持拼音首字母，空格分隔关键词')))
  }
  function save(query:string) {
    if(!prefs.history || !query || mode!=='quick' && mode!=='global') return
    const saved=read<Query[]>(historyKey,[])
    const record={mode,term:query,allWords:mode==='global'&&allWords,
      ...(mode==='global' && matchCase?{matchCase:true}:{}),
      ...(mode==='global' && wholeWord?{wholeWord:true}:{})}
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
      b.title=[item.term,item.allWords?t('全部关键词'):'',item.matchCase?t('区分大小写'):'',item.wholeWord?t('整词匹配'):''].filter(Boolean).join(' · ')
      b.onclick=()=>{
        allWords=item.allWords
        matchCase=!!item.matchCase
        wholeWord=!!item.wholeWord
        input.value=item.term
        show(mode)
        input.focus()
        actions.refresh()
      }
      chips.append(b)
    }
    const clear=control('Trash2',t('清空全部搜索记录'),()=>{
      localStorage.removeItem(historyKey)
      showRecent()
      input.focus()
    })
    history.append(icon('History',14),chips,clear)
  }
  function noteTools(marks:Mark[]) {
    const id=++generation
    const label=el('span',t('↑ ↓ 选择　 ↵ 回到原文'))
    const button=el('button',t('导出 Markdown'))
    button.id='export-notes'
    button.title=isEnglish()?'Export '+itemCount(marks.length,'entry','entries'):t('导出当前筛选的 ')+marks.length+t(' 条记录')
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
    options:()=>({scope,allWords:mode==='global'&&allWords,matchCase:mode==='global'&&matchCase,wholeWord:mode==='global'&&wholeWord}),
    matching:(term:string)=>filterMarks(actions.marks(),term,filters)}
}
