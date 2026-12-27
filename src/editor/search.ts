import {t} from '../../shared/i18n'
import {wholeAt,fold} from '../../shared/matches'
import {EditorView,type Panel} from '@codemirror/view'
import {SearchQuery,closeSearchPanel,findNext,findPrevious,getSearchQuery,openSearchPanel,
  replaceAll,replaceNext,search,searchPanelOpen,setSearchQuery} from '@codemirror/search'
import {control,el} from '../ui'

// CodeMirror normalizes using NFKD. Only accept canonically equivalent
// original spans so a literal replacement cannot change a ligature or part
// of an accented character. Keep contractions and identifiers intact.
function literalQuery(search:string,replace:string,caseSensitive:boolean,wholeWord:boolean) {
  const term=fold(search,caseSensitive)
  return new SearchQuery({search,replace,literal:true,caseSensitive,wholeWord,
    test:(match,state,from,to)=>{
      if(fold(match,caseSensitive)!==term) return false
      const start=Math.max(0,from-4),end=Math.min(state.doc.length,to+4)
      const context=state.sliceDoc(start,end)
      if(/^\p{M}/u.test(context.slice(to-start))) return false
      return !wholeWord || wholeAt(context,from-start,to-start)
    }})
}

export function showFind(view:EditorView,command:'find'|'replace'|'prev'|'next') {
  if(command==='next' || command==='prev') {
    if(getSearchQuery(view.state).valid) {
      if(command==='next') findNext(view)
      else findPrevious(view)
      return
    }
  }
  openSearchPanel(view)
  const q=getSearchQuery(view.state)
  if(q.valid && !q.test) view.dispatch({effects:setSearchQuery.of(literalQuery(q.search,q.replace,q.caseSensitive,q.wholeWord))})
  if(command==='replace') view.dom.querySelector<HTMLButtonElement>('.replace-toggle[aria-expanded=false]')?.click()
  view.dom.querySelector<HTMLInputElement>('[main-field]')?.select()
}

export function dismissFind(view:EditorView) {
  return searchPanelOpen(view.state) && closeSearchPanel(view)
}

function panel(view:EditorView):Panel {
  const dom=el('div','','edit-find')
  const row=el('div'),extra=el('div','','edit-replace')
  const query=el('input'),replacement=el('input')
  query.setAttribute('main-field','true')
  for(const input of [query,replacement]) {
    input.placeholder=input===query?t('查找文字'):t('替换为')
    input.ariaLabel=input.placeholder
    input.autocomplete='off'
    input.spellcheck=false
  }
  replacement.maxLength=query.maxLength=2000
  const count=el('output')
  const toggle=control('ChevronRight',t('显示替换'),()=>{
    extra.hidden=!extra.hidden
    toggle.ariaExpanded=String(!extra.hidden)
    if(!extra.hidden) replacement.focus()
    else query.focus()
  })
  toggle.ariaExpanded='false'
  toggle.className='replace-toggle'
  const matchCase=control('CaseSensitive',t('区分大小写'),()=>{
    matchCase.ariaPressed=String(matchCase.ariaPressed!=='true')
    setQuery(true)
    query.focus()
  },17)
  const whole=control('WholeWord',t('整词匹配'),()=>{
    whole.ariaPressed=String(whole.ariaPressed!=='true')
    setQuery(true)
    query.focus()
  },17)
  whole.className='whole-word'
  const go=(forward=true)=>forward?findNext(view):findPrevious(view)
  const prev=control('ChevronUp',t('上一个  ⇧↵'),()=>go(false))
  const next=control('ChevronDown',t('下一个  ↵'),()=>go())
  const close=control('X',t('关闭查找  Esc'),()=>closeSearchPanel(view))
  const once=el('button',t('替换')),all=el('button',t('全部替换'))
  once.onclick=()=>replaceNext(view)
  all.onclick=()=>replaceAll(view)
  row.append(toggle,query,matchCase,whole,count,prev,next,close)
  extra.append(replacement,once,all)
  extra.hidden=true
  dom.append(row,extra)
  let timer=0,over=false,total=0
  // Bound work for short queries in large documents. Replacing millions of
  // matches would otherwise allocate a transaction larger than the document.
  const limit=10000
  function updateCount() {
    const {state}=view
    const typed=getSearchQuery(state)
    const {from,to}=state.selection.main
    let current=0
    total=0
    over=false
    if(typed.valid) {
      const cursor=typed.getCursor(state)
      for(let match=cursor.next();!match.done;match=cursor.next()) {
        if(++total>limit) {over=true;break}
        if(match.value.from===from && match.value.to===to) current=total
      }
    }
    count.textContent=!typed.valid?'':over?t('1 万+'):current?current+' / '+total:String(total)
    next.disabled=prev.disabled=once.disabled=!total
    const large=total*replacement.value.length>12*1024*1024
    all.disabled=over || large || !total
    all.title=over || large?t('匹配过多，请缩小查找范围'):t('替换全部匹配  ⌘↵')
  }
  function setQuery(move:boolean) {
    const q=literalQuery(query.value,replacement.value,matchCase.ariaPressed==='true',whole.ariaPressed==='true')
    view.dispatch({effects:setSearchQuery.of(q)})
    if(move && q.valid) {
      const {state}=view
      const found=q.getCursor(state,state.selection.main.from).next()
      const first=found.done?q.getCursor(state).next():found
      if(!first.done) view.dispatch({selection:{anchor:first.value.from,head:first.value.to},scrollIntoView:true})
    }
    updateCount()
  }
  function sync() {
    const q=getSearchQuery(view.state)
    if(query.value!==q.search) query.value=q.search
    if(replacement.value!==q.replace) replacement.value=q.replace
    matchCase.ariaPressed=String(q.caseSensitive)
    whole.ariaPressed=String(q.wholeWord)
  }
  for(const input of [query,replacement]) {
    input.oninput=e=>{if(!(e as InputEvent).isComposing) setQuery(input===query)}
    input.addEventListener('compositionend',()=>setQuery(input===query))
    input.onkeydown=e=>{
      if(e.isComposing || e.key!=='Enter') return
      e.preventDefault()
      if(input===query) go(!e.shiftKey)
      else if(e.metaKey || e.ctrlKey) all.click()
      else once.click()
    }
  }
  sync()
  updateCount()
  return {
    dom,top:true,mount(){query.select()},
    update(update) {
      if(!getSearchQuery(update.startState).eq(getSearchQuery(update.state))) sync()
      if(update.docChanged || update.selectionSet || update.transactions.some(t=>t.effects.some(f=>f.is(setSearchQuery)))) {
        clearTimeout(timer)
        timer=window.setTimeout(updateCount,50)
      }
    },
    destroy(){clearTimeout(timer)}
  }
}

export const findExtension=search({top:true,literal:true,createPanel:panel})
