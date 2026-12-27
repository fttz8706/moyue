import {t} from '../../shared/i18n'
import type {EditorView} from '@codemirror/view'
import type {Text} from '@codemirror/state'
import {markdownStem,type EditFile,type EditStart,type ExitMode} from '../../native/shared'
import {el} from '../ui'
import {icon} from '../icons'
import {confirmEdit,closeButton,dismissPopup} from './dialog'

export interface Hooks {
  toast:(message:string)=>void
  command:(action:'open'|'new'|'settings')=>Promise<void>
  close:(path:string,exit?:ExitMode)=>Promise<void>
  position?:number
}

export function editSession(root:HTMLElement,view:EditorView,start:EditStart,hooks:Hooks,
    refresh:()=>void,destroy:()=>void,signal:AbortSignal) {
  const bridge=window.reader
  const {id}=start
  const filename=root.querySelector<HTMLElement>('bdi.edit-name') ?? el('bdi','','edit-name')
  const input=root.querySelector<HTMLInputElement>('input.edit-name')
  const draftName=()=>!file.path && input ? input.value.trim().replace(/(\.md)+$/i,'').trim() : ''
  const status=root.querySelector<HTMLElement>('.edit-state')!
  const format=root.querySelector<HTMLElement>('.edit-encoding')!
  const button=root.querySelector<HTMLButtonElement>('#edit-save')!
  const banner=root.querySelector<HTMLElement>('.edit-notice')!
  const panes=root.querySelector<HTMLElement>('.edit-panes')!
  let file:EditFile=start
  let baseline:Text|undefined=start.recovered?undefined:view.state.doc
  let dirty=start.recovered,conflict=start.conflict,recovered=start.recovered
  let locked=false,writing=false,closing=false,allowInput=false,saveAgain=false
  let message='',draftMessage='',drafted=false
  let changeRequest=0,generation=0,timer=0,due=0
  let pendingExit:ExitMode|undefined
  let pendingSave:Promise<boolean>|undefined

  function update() {
    if(file.path) {
      if(input?.isConnected) input.replaceWith(filename)
      filename.textContent=markdownStem(file.name)
    } else if(input) input.disabled=locked
    filename.title=file.path || file.folder || t('首次保存时选择文件夹')
    root.dataset.dirty=String(dirty)
    root.dataset.busy=String(locked)
    button.disabled=locked || !dirty && !!file.path && !conflict
    status.textContent=writing?t('保存中…'):dirty?t('未保存'):file.path?t('已保存'):t('新建')
    status.title=dirty?t('按 ⌘S 保存文档'):''
    format.textContent=file.encoding+(file.bom && file.encoding==='UTF-8'?' BOM':'')+'  ·  '+(file.mixed?t('混合换行'):file.ending)
    const hint=root.querySelector<HTMLElement>('.edit-hint')!
    hint.textContent=dirty && drafted?t('本机草稿已更新'):!file.path && file.folder?t('保存到 ')+(file.folder.split('/').at(-1)||'/'):''
    hint.title=file.folder
    const info=message || draftMessage || (conflict?t('磁盘文件已更改或无法访问。当前编辑内容已保留。'):
      recovered?t('已恢复上次未保存的草稿。确认内容后按 ⌘S 保存。'):
      file.mixed?t('这份文件的换行符不一致。保存前会请你确认统一格式。'):'')
    banner.hidden=!info
    if(!info) return
    const label=el('span',info)
    banner.replaceChildren(icon(conflict || message || draftMessage?'TriangleAlert':'Info',16),label)
    if(conflict || message) {
      const copy=el('button',t('另存为…'))
      copy.onclick=()=>void save(true)
      banner.append(copy)
    }
    if(message || recovered && !conflict) banner.append(closeButton(()=>{
      if(message) message=''
      else recovered=false
      update()
    }))
  }

  function report(text:string) {message=text;update()}

  async function check(path:string) {
    if(!path || file.path!==path || locked || signal.aborted) return
    const token=++changeRequest
    const different=await bridge.editChanged(id).catch(()=>true)
    if(!signal.aborted && !locked && token===changeRequest && conflict!==different) {
      conflict=different
      update()
    }
  }

  function cancelDraft() {
    clearTimeout(timer)
    timer=due=0
    generation++
  }

  async function snapshot() {
    cancelDraft()
    const token=generation
    const error=await bridge.editDraft(id,dirty?view.state.doc.toString():null,view.state.selection.main.head,draftName())
      .catch(()=>t('未能更新本机草稿，请尽快保存文档'))
    if(token!==generation || signal.aborted) return
    drafted=dirty && !error
    draftMessage=error
    update()
  }
  function change() {
    // Naming a new document alone is not a content edit. An empty existing
    // document can still represent a deliberate deletion of its original text.
    const next=file.path ? !baseline || !view.state.doc.eq(baseline) : view.state.doc.length>0
    const redraw=next!==dirty || drafted || !!message
    if(next!==dirty) {dirty=next;bridge.editDirty(id,dirty)}
    generation++
    clearTimeout(timer)
    drafted=false
    message=''
    // Continuous typing gets a checkpoint at least every three seconds.
    if(!due) due=performance.now()+3000
    timer=window.setTimeout(()=>void snapshot(),dirty?Math.min(460,due-performance.now()):0)
    if(redraw) update()
  }
  if(input) {
    input.oninput=()=>{if(dirty || message) change()}
    input.onblur=()=>{input.value=draftName()}
  }
  window.addEventListener('blur',()=>{
    if(!locked && timer) void snapshot()
  },{signal})
  window.addEventListener('focus',()=>void check(file.path),{signal})

  function freeze(on:boolean,keepTyping=false) {
    locked=on
    allowInput=on && keepTyping
    panes.inert=on && !allowInput
    if(on) {
      ++changeRequest
      dismissPopup(root)
    }
    update()
    if(!on && !signal.aborted) {
      if(!view.dom.closest('[hidden]') && !view.hasFocus && !(document.activeElement instanceof HTMLInputElement)) view.focus()
      if(pendingExit) {
        const requested=pendingExit
        pendingExit=undefined
        void finish(requested)
      } else void check(file.path)
    }
  }

  async function mixedOK() {
    return !file.mixed || await confirmEdit(root,t('统一换行符？'),t('文件包含多种换行符，保存时将统一为 {0}。',file.ending),[
      ['cancel',t('取消')],['confirm',t('统一并保存')]
    ])==='confirm'
  }
  async function chooseCopy(detail:string) {
    return await confirmEdit(root,t('保留两个版本？'),detail,[
      ['cancel',t('返回编辑')],['copy',t('另存为…')]
    ])==='copy'
  }

  async function commit(copy:boolean) {
    if(!dirty && file.path && !copy && !conflict) return true
    // Text is immutable. Keep exactly the revision requested by the user,
    // even if more input arrives while the checkpoint or disk write is busy.
    const requested=view.state.doc
    if(timer || dirty && !drafted) await snapshot()
    if(!copy && conflict) {
      if(!await chooseCopy(t('原文件已在其他位置更改或无法访问。另存为可保留你在墨阅中的编辑。'))) return false
      copy=true
    }
    if(!await mixedOK()) return false
    writing=true
    message=''
    update()
    const text=requested.toString()
    try {
      let result=await bridge.saveEdit(id,text,copy,draftName())
      if(result && 'error' in result && result.conflict && !copy) {
        conflict=true
        if(!await chooseCopy(result.error)) return false
        result=await bridge.saveEdit(id,text,true)
      }
      if(!result) return false
      if('error' in result) {
        message=result.error
        return false
      }
      const moved=file.path!==result.path
      file=result
      cancelDraft()
      baseline=requested
      conflict=recovered=drafted=false
      dirty=!view.state.doc.eq(requested)
      draftMessage=''
      bridge.editDirty(id,dirty)
      if(dirty) void snapshot()
      if(moved) {
        localStorage.removeItem('moyue.home')
        refresh()
      }
      return true
    } catch {
      message=t('未能完成保存，请检查磁盘和文件权限后重试')
      return false
    } finally {writing=false;update()}
  }

  async function save(copy=false) {
    if(signal.aborted || view.composing || root.querySelector('dialog[open]')) return false
    if(locked) {
      if(allowInput && !copy) saveAgain=true
      return false
    }
    freeze(true,!!file.path && !copy && !conflict && !file.mixed)
    async function flush() {
      do {
        saveAgain=false
        if(!await commit(copy)) return false
      } while(saveAgain && dirty && !view.composing)
      return true
    }
    try {
      pendingSave=flush()
      return await pendingSave
    } finally {pendingSave=undefined;saveAgain=false;freeze(false)}
  }

  async function finish(exit?:ExitMode):Promise<boolean> {
    if(signal.aborted || closing) return false
    if(locked) {
      if(exit) pendingExit=exit
      // ⌘S followed immediately by ⌘W, ⌘E or opening a new file should wait
      // for the write. A failed/cancelled write must leave the editor intact.
      else if(pendingSave && !root.querySelector('dialog[open]') && await pendingSave) return finish()
      return false
    }
    const modal=root.querySelector<HTMLDialogElement>('dialog[open]')
    if(modal) {
      modal.close()
      if(!exit) return false
    }
    if(view.composing) {
      hooks.toast(t('请先完成当前文字输入'))
      return false
    }
    closing=true
    freeze(true)
    try {
      if(dirty) {
        if(timer || !drafted) await snapshot()
        const name=file.path?markdownStem(file.name):draftName()||t('未命名')
        const choice=await confirmEdit(root,t('保存对“{0}”的更改？',name),
          t('如果不保存，这次的修改和本机恢复草稿都将丢失。'),[
            ['discard',t('不保存')],['cancel',t('取消')],[conflict?'copy':'save',conflict?t('另存为…'):t('保存')]
          ])
        if(choice==='cancel') return false
        if(choice!=='discard' && !await commit(choice==='copy')) return false
      }
      cancelDraft()
      const warning=await bridge.endEdit(id,exit)
      destroy()
      await hooks.close(file.path,exit)
      if(warning) hooks.toast(warning)
      return true
    } catch {
      if(!signal.aborted) report(t('无法结束编辑，请先保存再重试'))
      return false
    } finally {
      closing=false
      if(!signal.aborted) freeze(false)
    }
  }

  function relocate(move:(path:string)=>string) {
    if(move(file.path)===file.path && move(file.folder)===file.folder) return
    file.path=move(file.path)
    file.folder=move(file.folder)
    if(file.path) file.name=file.path.split('/').at(-1)!
    update()
    if(dirty && !locked) void snapshot()
    void check(file.path)
  }
  signal.addEventListener('abort',cancelDraft)
  update()
  return {save,finish,change,check,relocate,file:()=>file,locked:()=>locked,readOnly:()=>locked && !allowInput}
}
