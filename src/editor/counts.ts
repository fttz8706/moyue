import {syntaxTree} from '@codemirror/language'
import type {Text} from '@codemirror/state'
import type {EditorView} from '@codemirror/view'
import {statistics,type Statistics} from '../../shared/statistics'
import {countControl,selectionStats} from '../counts'
import {markdownStatistics} from '../prose-parser'

function codeSelected(view:EditorView) {
  const {state}=view,{from,to}=state.selection.main
  const node=syntaxTree(state).resolveInner(from,1)
  for(let part:typeof node|null=node;part;part=part.parent)
    if(part.to>=to && /^(InlineCode|FencedCode|CodeBlock|URL|LinkTitle|HTMLBlock|CommentBlock)$/.test(part.name))
      return true
  return false
}

export function editorCounts(button:HTMLButtonElement,view:EditorView,pane:HTMLElement,
    preview:()=>Statistics|undefined,signal:AbortSignal) {
  const control=countControl(button)
  let cached:Text|undefined,total:Statistics|undefined,worker:Worker|undefined
  let serial=0,timer=0,busy=false
  const source=view.dom.parentElement!
  let languageSet=false
  function present(value:Statistics,selected:boolean) {
    if(!selected) {
      cached=view.state.doc
      total=value
      if(!languageSet && value.language!=='und') {
        // Never let language guessing keep reflowing a draft as the user types.
        languageSet=true
        source.dataset.language=value.language
        source.lang=value.language
        view.requestMeasure()
      }
    }
    control.show(value,selected)
  }
  function stopWorker() {
    worker?.terminate()
    worker=undefined
    busy=false
  }
  function update() {
    if(signal.aborted) return
    const {state}=view
    const range=state.selection.main
    const onRight=!pane.hidden && selectionStats(pane)
    if(onRight) {control.show(onRight,true);return}
    const selected=!range.empty && !source.hidden
    if(!selected) {
      const value=state.doc===cached?total:preview()
      if(value) {present(value,false);return}
    }
    const length=selected?range.to-range.from:state.doc.length
    if(selected && codeSelected(view)) {control.show(statistics(''),true);return}
    const text=selected?state.sliceDoc(range.from,range.to):state.doc.toString()
    if(length<60000) {
      try {present(markdownStatistics(text),selected)}
      catch {control.unavailable()}
      return
    }
    const id=serial
    if(busy) stopWorker()
    control.unavailable(true)
    try {
      worker??=new Worker(new URL('./count-worker.ts',import.meta.url),{type:'module'})
      const current=worker
      worker.onmessage=({data})=>{
        if(current!==worker || data.id!==id) return
        busy=false
        if(id!==serial || signal.aborted) return
        if(data.stats) present(data.stats,selected)
        else control.unavailable()
      }
      worker.onerror=()=>{
        if(current!==worker) return
        stopWorker()
        if(id===serial && !signal.aborted) control.unavailable()
      }
      busy=true
      worker.postMessage({id,text})
    } catch {stopWorker();control.unavailable()}
  }
  function schedule(changed=false) {
    serial++
    clearTimeout(timer)
    // Reuse an idle parser across edits. Interrupt only obsolete work.
    if(changed && busy) stopWorker()
    timer=window.setTimeout(update,changed?(view.state.doc.length>60000?650:300):85)
  }
  let selectedInPreview=false
  document.addEventListener('selectionchange',()=>{
    const previous=selectedInPreview
    selectedInPreview=pane.contains(getSelection()?.anchorNode||null)
    if(previous || selectedInPreview) schedule()
  },{signal})
  document.addEventListener('moyue-statistics',control.refresh,{signal})
  signal.addEventListener('abort',()=>{clearTimeout(timer);stopWorker()})
  update()
  return {schedule}
}
