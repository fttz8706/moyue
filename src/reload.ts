import {prefs} from './appearance'
import {el} from './ui'
import {icon} from './icons'
import type {DocumentData} from '../native/shared'

// Refresh the active reader without reopening a tab, reordering recent files,
// replacing an in-flight user navigation or registering another file watcher.
export function externalUpdates(actions:{
  current:()=>DocumentData|undefined, blocked:()=>boolean, inspecting:()=>boolean,
  replace:(file:DocumentData,manual:boolean)=>void,unavailable:()=>()=>void,changed:()=>void,verified:()=>void
}) {
  const main=document.querySelector('main')!
  const bar=el('div')
  bar.id='external-update'
  bar.hidden=true
  const status=el('span')
  status.role='status'
  const button=el('button')
  bar.append(icon('RefreshCw',13),status,button)
  document.querySelector('#progress-nav')!.before(bar)
  let serial=0,timer=0,streaming=0,pressed=false,checking=0
  let waiting=false,empty=false
  let dismissWarning:(()=>void)|undefined
  function show(message:string,label='') {
    empty=false
    bar.hidden=!message
    status.textContent=message
    button.textContent=label
    button.hidden=!label
    button.ariaLabel=message+'，'+label
  }
  function clearWarning() {
    dismissWarning?.()
    dismissWarning=undefined
  }
  function cancel() {
    ++serial
    clearTimeout(timer)
    clearTimeout(streaming)
    streaming=0
    waiting=false
    clearWarning()
    show('')
  }
  const blocked=()=>pressed || actions.blocked() ||
    Boolean(document.querySelector('dialog[open],:popover-open,body.focused,#menu:not([hidden])')) ||
    (!getSelection()?.isCollapsed && main.contains(getSelection()?.anchorNode??null))
  function defer() {
    if(!prefs.refresh || actions.inspecting()) {
      show(actions.inspecting()?'又有更新':'文件有更新','载入新版')
      return true
    }
    if(!blocked()) return false
    waiting=true
    show('有新版，结束当前操作后更新')
    return true
  }
  async function read(manual=false,allowEmpty=false,retry=true) {
    const current=actions.current()
    if(!current?.path) return
    const id=++serial
    clearTimeout(timer)
    timer=0
    clearTimeout(streaming)
    streaming=0
    waiting=false
    if(!manual && defer()) return
    const path=current.path
    checking=id
    const next=await window.reader.peek(path).catch(()=>null)
    if(checking===id) checking=0
    if(id!==serial || current!==actions.current()) return
    // A confirmed rename moves the open document without navigating. Discard
    // the old path's reply and check the new path after the quiet period.
    if(current.path!==path) return changed()
    if(!manual && defer()) return
    if(next) clearWarning()
    if(!next || !allowEmpty && !next.text.trim() && current.text.trim()) {
      if(!manual && retry) {
        timer=window.setTimeout(()=>void read(false,false,false),850)
        return
      }
      if(!next) {
        show('暂时无法读取，仍显示上一版','重试')
        if(!dismissWarning || manual) dismissWarning=actions.unavailable()
      } else {show('文件已清空，仍显示上一版','载入空文档');empty=true}
      return
    }
    cancel()
    if(!manual && current.text===next.text) {
      current.modified=next.modified
      current.encoding=next.encoding
      actions.verified()
      return
    }
    actions.replace(next,manual)
  }
  function changed() {
    ++serial
    waiting=false
    // A confirmation for an earlier truncation cannot authorize loading the
    // next version while an editor is still replacing the file.
    if(empty) show('')
    actions.changed()
    clearTimeout(timer)
    if(!streaming) streaming=window.setTimeout(()=>show('文档正在更新…'),3000)
    timer=window.setTimeout(()=>void read(),800)
  }
  function resume() {
    if(waiting && !blocked()) void read()
  }
  main.addEventListener('pointerdown',()=>{pressed=true})
  const release=()=>{pressed=false;resume()}
  window.addEventListener('pointerup',release)
  window.addEventListener('pointercancel',release)
  window.addEventListener('blur',release)
  window.addEventListener('focus',()=>{
    // A volume can return without a file notification. Only probe a failed
    // read, and keep the usual selection, review and manual-refresh rules.
    if(dismissWarning && checking!==serial && !timer && !waiting && prefs.refresh && !actions.inspecting() && !blocked())
      void read(false,false,false)
  })
  document.addEventListener('selectionchange',resume)
  document.addEventListener('close',resume,true)
  document.addEventListener('toggle',resume,true)
  const observer=new MutationObserver(resume)
  observer.observe(document.body,{attributes:true,attributeFilter:['class']})
  observer.observe(document.querySelector('#find')!,{attributes:true,attributeFilter:['hidden']})
  observer.observe(document.querySelector('#menu')!,{attributes:true,attributeFilter:['hidden']})
  button.onclick=()=>void read(true,empty)
  return {changed,cancel,resume,reload:()=>read(true)}
}
