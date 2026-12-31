import type {DocumentData} from '../native/shared'
import {el} from './ui'
import {icon} from './icons'

// A reference can be an intentionally older version. Notify about actual
// text changes, but leave both the displayed copy and its selection alone
// until the reader asks for a new snapshot.
export function referenceUpdates(current:()=>DocumentData|undefined,replace:(next:DocumentData)=>void) {
  const bar=el('div')
  bar.id='reference-update'
  bar.hidden=true
  const status=el('span'),button=el('button')
  status.role='status'
  bar.append(icon('RefreshCw',14),status,button)
  document.querySelector('#secondary')!.before(bar)
  let serial=0,timer=0,missing=false,empty=false
  function show(message='',action='') {
    bar.hidden=!message
    status.textContent=message
    button.hidden=!action
    button.textContent=action
    button.ariaLabel=message+'，'+action
  }
  function cancel() {
    serial++
    clearTimeout(timer)
    timer=0
    empty=missing=false
    show()
  }
  async function check(load=false,allowEmpty=false) {
    const doc=current()
    if(!doc) return
    const id=++serial,path=doc.path
    clearTimeout(timer)
    timer=0
    const next=await window.reader.peek(path).catch(()=>null)
    if(id!==serial || current()!==doc || doc.path!==path) return
    missing=!next
    if(!next) {
      empty=false
      show('右栏暂时无法读取，保留上一版','重试')
      return
    }
    if(doc.text===next.text && !load) {
      doc.modified=next.modified
      doc.encoding=next.encoding
      cancel()
      return
    }
    empty=!!doc.text.trim() && !next.text.trim()
    if(empty && !allowEmpty) return show('右栏文件已清空','载入空文档')
    if(!load) return show('右栏有更新','载入新版')
    const focused=bar.contains(document.activeElement)
    cancel()
    replace(next)
    if(focused) document.querySelector<HTMLElement>('#secondary')!.focus({preventScroll:true})
  }
  function changed() {
    serial++
    clearTimeout(timer)
    if(empty) {empty=false;show()}
    timer=window.setTimeout(()=>void check(),600)
  }
  window.addEventListener('focus',()=>{if(missing && !timer) void check()})
  button.onclick=()=>void check(true,empty)
  return {changed,cancel,reload:()=>check(true),pending:()=>!!timer || !bar.hidden}
}
