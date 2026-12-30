import {prefs} from './appearance'
import {control,el} from './ui'
import {icon} from './icons'
import {rememberFolds,unfold} from './reading'
import type {outline as buildOutline} from './outline'
import type {readingPosition,Place} from './places'
import type {DocumentView} from './render'
import type {Blocks} from './document-blocks'
import {findReviewPoint,typeOfChange,type Change} from './block-diff'
import {changeDetails} from './excerpt-diff'
import {changeHistory,type OwnEdit,type Baseline} from './change-history'

type OpenPage={path:string,article:HTMLElement,view:DocumentView,blocks:Blocks}
type Departure={place:Place,folds:()=>void,openedOutline?:boolean}
type Comparison={baseline:Baseline,changes:Change[]|null}

export function changeReview(main:HTMLElement,position:ReturnType<typeof readingPosition>,
  outline:ReturnType<typeof buildOutline>,prepare:()=>void,recent:()=>string[],toast:(s:string)=>void) {
  const history=changeHistory()
  const storage='moyue.comparisons'
  const saving=()=>prefs.remember===true && prefs.rememberChanges===true
  let warned=false
  function persist(settingChanged=false) {
    if(!saving() && !settingChanged) return
    try {
      const encoded=saving()?history.saved(recent()):null
      if(encoded) localStorage.setItem(storage,encoded)
      else localStorage.removeItem(storage)
    } catch {
      // A stale comparison is worse than starting afresh on the next launch.
      try {localStorage.removeItem(storage)} catch { /* Storage is inaccessible. */ }
      if(!warned) toast('无法保存跨次对照，本次阅读仍可核对更新')
      warned=true
    }
  }
  function restore() {
    if(saving()) {
      try {history.load(localStorage.getItem(storage),recent())} catch { /* No usable local data. */ }
    }
    persist(true)
  }
  let page:OpenPage|undefined,comparison:Comparison|undefined
  let departure:Departure|undefined,current=0,resumeIndex=-1
  let undo:(()=>void)|undefined,timer=0

  const bar=el('div')
  bar.id='changes'
  bar.role='group'
  bar.ariaLabel='文档更新'
  bar.hidden=true
  document.querySelector('#progress-nav')!.before(bar)
  const entry=el('button','','change-entry')
  entry.ariaLive='polite'
  entry.onclick=()=>go(0)
  const resume=el('button','继续核对','change-resume')
  resume.onclick=continueReview
  const status=el('span','','change-status')
  status.role='status'
  status.id='change-position'
  status.ariaAtomic='true'
  const earlier=control('ChevronLeft','上一处',()=>go(current-1))
  const later=control('ChevronRight','下一处',()=>go(current+1))
  const back=el('button','回到原处','change-back')
  back.prepend(icon('CornerDownLeft',14))
  back.onclick=()=>stop()
  const done=el('button','本轮已看完','change-done')
  done.onclick=confirm
  const more=control('Ellipsis','更新选项',options)
  more.className='change-menu'
  more.ariaHasPopup='dialog'
  const old=el('button','','change-before')
  for(const button of [earlier,later,back,old]) button.setAttribute('aria-describedby',status.id)
  old.ariaHasPopup='dialog'
  old.onclick=previous
  const revert=el('button','撤销')
  revert.title='撤销上次确认'
  revert.onclick=()=>{
    if(!undo || !page) return
    undo()
    resetUndo()
    refresh()
    entry.focus({preventScroll:true})
  }
  bar.append(entry,resume,status,earlier,later,old,back,done,more,revert)

  const menu=el('div','','floating')
  menu.id='change-details'
  menu.role='dialog'
  menu.popover='auto'
  document.body.append(menu)
  let trigger:HTMLButtonElement|undefined
  function closeMenu() {
    if(menu.matches(':popover-open')) menu.hidePopover()
  }
  function pop(button:HTMLButtonElement) {
    trigger=button
    menu.ariaLabel=button.title
    button.ariaExpanded='true'
    menu.showPopover()
    menu.scrollTop=0
    const rect=button.getBoundingClientRect()
    menu.style.left=Math.max(10,Math.min(innerWidth-menu.offsetWidth-10,rect.right-menu.offsetWidth))+'px'
    menu.style.bottom=innerHeight-rect.top+8+'px'
    menu.querySelector('button')?.focus({preventScroll:true})
  }
  menu.ontoggle=()=>{
    if(!menu.matches(':popover-open')) {
      if(trigger) trigger.ariaExpanded='false'
      menu.replaceChildren()
    }
  }
  window.addEventListener('resize',closeMenu)
  menu.onkeydown=e=>{
    if(e.key==='Escape') {
      e.stopPropagation()
      e.preventDefault()
      closeMenu()
      trigger?.focus({preventScroll:true})
    }
  }
  function reason() {
    const baseline=comparison?.baseline
    return (baseline?.confirmed?'自上次确认后':'自首次打开后')+(baseline?.own?' · 含你保存的修改':'')
  }
  function options() {
    if(!comparison) return
    menu.replaceChildren(el('small',reason()))
    if(!departure && comparison.baseline.point) {
      const again=el('button','继续核对')
      again.title=resume.title
      again.onclick=continueReview
      menu.append(again)
    }
    if(comparison.changes?.length) {
      const first=el('button','从头核对')
      first.onclick=()=>go(0)
      menu.append(first)
    }
    const confirmAll=el('button','本轮已看完')
    confirmAll.prepend(icon('Check',15))
    confirmAll.onclick=confirm
    menu.append(confirmAll)
    pop(more)
  }
  function previous() {
    const change=comparison?.changes?.[current]
    if(!departure || !change || !page) return
    const detail=changeDetails(change,comparison!.baseline.snapshot.excerpts,page.blocks.snapshot.excerpts)
    const deleted=typeOfChange(change)==='删除'
    const head=el('div',deleted?'删去的内容':'改动对照')
    head.append(control('X','关闭摘录',()=>{closeMenu();old.focus()},14))
    menu.replaceChildren(head)
    if(detail.reason) menu.append(el('small',detail.reason,'change-note'))
    else if(detail.runs) {
      const edits=detail.runs.filter(r=>r.before!==r.after)
      const {before,after}=edits[0]
      const describe=!before?'新增「'+after+'」':!after?'删去「'+before+'」':'「'+before+'」改为「'+after+'」'
      const brief=edits.length===1 && describe.length<=42 && (before+after).trim()
      menu.append(el('small',brief?describe:'删除线表示删去，下划线表示新增','change-note'))
    }
    function show(side:'before'|'after') {
      if(!detail[side]) return
      const first=side==='before'
      const box=el('section','','change-sample')
      const text=el('p')
      if(detail.runs) {
        for(const run of detail.runs) {
          if(run[side]) text.append(run.before===run.after?run[side]:el(first?'del':'ins',run[side]))
        }
      } else text.textContent=detail[side]
      box.append(el('strong',first?(deleted?'删除前':'改前'):'改后'),text)
      menu.append(box)
    }
    show('before')
    show('after')
    pop(old)
  }
  function resetUndo() {
    clearTimeout(timer)
    undo=undefined
  }
  function render() {
    const changes=comparison?.changes
    const change=changes?.[current]
    const active=!!departure
    const updated=!!comparison && changes?.length!==0
    bar.hidden=!undo && !updated
    bar.dataset.reviewing=String(active)
    entry.hidden=active || !updated
    resume.hidden=active || !comparison?.baseline.point
    resume.title='继续核对 · '+(resumeIndex<0?'位置已变化，将从第一处开始':'第 '+(resumeIndex+1)+' 处')
    resume.ariaLabel=resume.title
    back.hidden=done.hidden=!active
    more.hidden=!updated
    revert.hidden=!undo || active
    earlier.hidden=later.hidden=!active || !change
    earlier.disabled=current<=0
    later.disabled=current+1>=(changes?.length??0)
    old.hidden=!active || !change || change.oldStart===change.oldEnd
    old.textContent=change?.start===change?.end?'删除前':'改前'
    old.title=change?.start===change?.end?'查看删除前的摘录':'查看修改前后的文字对照'
    entry.textContent=changes?changes.length+' 处更新':'文档大幅更新'
    entry.ariaLabel=reason()+' · '+entry.textContent
    entry.ariaDescription=changes?.length?'从头核对':null
    entry.title=entry.ariaLabel+(entry.ariaDescription?' · '+entry.ariaDescription:'')
    status.hidden=!active && (!undo || updated)
    status.title=reason()
    status.ariaLabel=null
    if(undo && !active) status.textContent='本轮已看完'
    else if(active && change) {
      const type=typeOfChange(change)
      const label=type==='删除'?'此处删去 '+(change.oldEnd-change.oldStart)+' 段':type
      const section=outline.changeSection(current)
      status.ariaLabel=label+'，第 '+(current+1)+' 处，共 '+changes!.length+' 处'+(section?'，'+section:'')
      status.textContent=label+'　'+(current+1)+' / '+changes!.length
    } else status.textContent=active?'大幅更新，请按大纲核对':''
  }
  function clearHighlight() {
    page?.article.querySelectorAll('[data-change]').forEach(n=>n.removeAttribute('data-change'))
  }
  function target(i:number) {
    const {blocks,article}=page!
    const el=blocks.targets[i]
    if(el && article.contains(el)) return el
    return (article.children[blocks.slots[i]] || article.firstElementChild || article) as HTMLElement
  }
  function highlight() {
    const change=comparison?.changes?.[current]
    if(!page || !departure || !change) return
    const {start,end}=change
    const last=page.blocks.targets.length-1
    if(start===end) {
      const atEnd=start>last
      target(Math.min(start,last)).dataset.change=atEnd?'end':'delete'
    } else {
      const kind=change.oldStart===change.oldEnd?'insert':'edit'
      for(let i=start;i<end;i++) target(i).dataset.change=kind
    }
  }
  function continueReview() {
    const missing=resumeIndex<0
    go(missing?0:resumeIndex)
    if(missing) toast('上次核对的位置已变化，已从第一处开始')
  }
  function go(index:number) {
    if(!page || !comparison || index<0) return
    const {article,blocks,view}=page
    const {changes}=comparison
    if(changes && index>=changes.length) return
    prepare()
    closeMenu()
    if(!departure) {
      const place=position.save()??position.sample()
      departure={place,folds:rememberFolds(article,view.headings)}
      position.hold(place)
    }
    current=index
    clearHighlight()
    if(changes) {
      history.visit(comparison.baseline,changes[index],blocks.snapshot)
      resumeIndex=index
      persist()
      const {start,end}=changes[index]
      const last=blocks.targets.length-1
      const atEnd=start>last
      const node=target(Math.min(start,last))
      unfold(node)
      if(start===end && start>0) unfold(target(start-1))
      highlight()
      const rect=node.getBoundingClientRect()
      const top=(atEnd?rect.bottom:rect.top)-main.getBoundingClientRect().top
      const head=node.closest('table')?.tHead?.getBoundingClientRect().height||0
      let inset=Math.max(head+16,Math.min(88,main.clientHeight*.22))
      // Include a nearby section title, especially above the first table row.
      for(let i=start-1; i>=Math.max(0,start-4);i--) {
        if(blocks.snapshot.keys[i]>=0) continue
        const heading=target(i).getBoundingClientRect()
        const gap=rect.top-heading.top
        if(heading.height && gap<Math.min(200,main.clientHeight*.38)) inset=Math.max(inset,gap+24)
        break
      }
      main.scrollTop+=top-inset
    } else {
      main.scrollTop=0
      const toggle=document.querySelector<HTMLButtonElement>('#toggle-outline')!
      if(view.headings.length && toggle.ariaExpanded==='false') {
        departure.openedOutline=true
        toggle.click()
      }
    }
    position.save()
    render()
    outline.review(changes?index:undefined)
    if(!bar.contains(document.activeElement) || document.activeElement?.matches(':disabled,[hidden]')) {
      const button=later.hidden || later.disabled ? back : later
      button.focus({preventScroll:true})
    }
  }
  function stop() {
    closeMenu()
    if(!departure) return
    const {place,folds,openedOutline}=departure
    departure=undefined
    clearHighlight()
    folds()
    if(openedOutline) document.querySelector<HTMLButtonElement>('#toggle-outline[aria-expanded=true]')?.click()
    position.hold()
    position.restore(place)
    outline.review()
    render()
    main.focus({preventScroll:true})
  }
  function confirm() {
    if(!page || !comparison) return
    stop()
    const {path,blocks}=page
    resetUndo()
    undo=history.confirm(path,blocks.snapshot)
    refresh()
    revert.focus({preventScroll:true})
    timer=window.setTimeout(()=>{
      if(document.activeElement===revert) main.focus({preventScroll:true})
      resetUndo()
      render()
    },7000)
  }
  function refresh(edit?:OwnEdit) {
    const markers=new Map<HTMLElement,number[]>()
    comparison=page?history.compare(page.path,page.blocks.snapshot,edit):undefined
    resumeIndex=-1
    if(page && comparison?.changes?.length) {
      const point=comparison.baseline.point
      if(point) resumeIndex=findReviewPoint(point,comparison.changes,page.blocks.snapshot)
      const {keys}=page.blocks.snapshot
      let heading:HTMLElement|undefined,block=0
      for(const [i,{start,end}] of comparison.changes.entries()) {
        // Deletions sit before the next block, sometimes the next heading.
        const at=start===end?Math.max(0,start-1):start
        while(block<=at && block<keys.length) {
          if(keys[block]<0) heading=page.blocks.targets[block]
          block++
        }
        if(!heading) continue
        const indices=markers.get(heading)
        if(indices) indices.push(i)
        else markers.set(heading,[i])
      }
    }
    outline.mark(markers,go)
    render()
    persist()
  }
  function set(path:string,article:HTMLElement,view?:DocumentView,edit?:OwnEdit) {
    if(page?.path!==path || !view?.blocks || edit) resetUndo()
    page=path && view?.blocks?{path,article,view,blocks:view.blocks}:undefined
    refresh(edit)
  }
  function remove(path?:string,next?:string) {
    history.remove(path,next)
    if(!next && (!path || page?.path===path)) {
      stop()
      resetUndo()
      refresh()
    } else persist()
  }
  return {restore,set,remove,stop,highlight,count:history.count,active:()=>!!departure,
    notice:(path:string)=>recent().includes(path)?history.notice(path):'',
    stale:history.stale,
    settings(){
      if(!saving()) history.forgetRestored()
      persist(true)
    },
    rename(move:(p:string)=>string){
      if(page && move(page.path)!==page.path) {
        page.path=move(page.path)
        resetUndo()
        render()
      }
    }
  }
}
