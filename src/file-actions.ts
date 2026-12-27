import {t} from '../shared/i18n'
import {$,nameOf,read} from './ui'
import {reveal} from './motion'

export type FileChanged=(path:string,next:string,recent:string[])=>Promise<void>
const parent=(path:string)=>path.slice(0,path.lastIndexOf('/'))||'/'
const key=(folder:string)=>'moyue.order.'+folder
export function manualOrder(folder:string) {
  const value=read<string[]>(key(folder),[])
  return Array.isArray(value)?value:[]
}

export function updateOrder(path:string,next:string) {
  const folder=parent(path)
  const order=manualOrder(folder)
  try {
    if(order.includes(nameOf(path))) {
      const updated=order.map(n=>n===nameOf(path)?next && nameOf(next):n).filter(Boolean)
      localStorage.setItem(key(folder),JSON.stringify(updated))
    }
    if(next) for(const id of Object.keys(localStorage)) {
      if(id!==key(path) && !id.startsWith(key(path)+'/')) continue
      localStorage.setItem(key(next)+id.slice(key(path).length),localStorage.getItem(id)!)
      localStorage.removeItem(id)
    }
  } catch { /* Keep the open document in sync even if storage is full. */ }
}

export function fileActions(tree:HTMLElement,files:(folder:string)=>string[],redraw:(folder:string)=>void,changed:FileChanged,edit:(path:string)=>void) {
  const menu=$('#file-actions')
  const dialog=$<HTMLDialogElement>('#file-dialog')
  const input=$<HTMLInputElement>('#file-dialog input')
  const submit=$<HTMLButtonElement>('#file-dialog [type=submit]')
  const cancel=$<HTMLButtonElement>('#file-dialog [type=button]')
  const message=$('#file-dialog p')
  cancel.onclick=()=>dialog.close()
  function ask(path:string,remove:boolean) {
    menu.hidePopover()
    const name=nameOf(path)
    const dot=name.lastIndexOf('.')
    $('#file-title').textContent=remove?t('将“{0}”移到废纸篓？',name):t('重命名文档')
    input.disabled=input.hidden=remove
    input.value=name
    submit.textContent=remove?t('移到废纸篓'):t('重命名')
    submit.classList.toggle('danger',remove)
    message.textContent=''
    dialog.showModal()
    if(!remove) {input.focus();input.setSelectionRange(0,dot)}
    dialog.oncancel=e=>{if(submit.disabled)e.preventDefault()}
    dialog.onsubmit=async e=>{
      e.preventDefault()
      if(submit.disabled) return
      const value=input.value.trim()
      const target=value.includes('.')?value:value+name.slice(dot)
      if(!remove && target===name) return dialog.close()
      cancel.disabled=submit.disabled=true
      try {
        const result=await window.reader.changeFile(path,remove?null:target)
          .catch(()=>({error:t('文件操作失败，请刷新后重试')}))
        if('error' in result) {message.textContent=result.error;return}
        dialog.close()
        updateOrder(path,result.path)
        await changed(path,result.path,result.recent)
      } finally {cancel.disabled=submit.disabled=false}
    }
  }
  // On Linux contextmenu fires before pointerup, which would immediately
  // light-dismiss an automatic popover opened on the same right click.
  const dismiss=()=>{if(menu.matches(':popover-open')) menu.hidePopover()}
  document.addEventListener('pointerdown',e=>{
    if(!menu.contains(e.target as Node)) dismiss()
  },true)
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && menu.matches(':popover-open')) {
      e.stopPropagation()
      dismiss()
    }
  },true)
  window.addEventListener('blur',dismiss)
  window.addEventListener('resize',dismiss)
  tree.addEventListener('scroll',dismiss)
  tree.oncontextmenu=e=>{
    const button=(e.target as Element).closest<HTMLButtonElement>('.tree-file')
    if(!button) return
    e.preventDefault()
    const path=button.dataset.path!
    $('#edit-file').onclick=()=>{menu.hidePopover();edit(path)}
    $('#rename-file').onclick=()=>ask(path,false)
    $('#delete-file').onclick=()=>ask(path,true)
    menu.showPopover()
    menu.style.left=Math.min(e.clientX,innerWidth-menu.offsetWidth-8)+'px'
    menu.style.top=Math.min(e.clientY,innerHeight-menu.offsetHeight-8)+'px'
  }

  let source:HTMLElement|undefined,target:HTMLElement|undefined
  function clearTarget() {
    target?.classList.remove('insert-before','insert-after')
    target=undefined
  }
  function finish() {
    clearTarget()
    source?.classList.remove('dragging')
    source=undefined
  }
  tree.addEventListener('dragstart',e=>{
    const button=(e.target as Element).closest<HTMLElement>('.tree-file')
    if(!button) return
    source=button
    e.dataTransfer!.effectAllowed='move'
    e.dataTransfer!.setData('application/x-moyue-file',button.dataset.path!)
    button.classList.add('dragging')
    button.ondragend=finish
  })
  tree.addEventListener('dragleave',e=>{
    if(!tree.contains(e.relatedTarget as Node|null)) clearTarget()
  })
  tree.addEventListener('dragover',e=>{
    if(!source) return
    const button=(e.target as Element).closest<HTMLElement>('.tree-file')
    if(button!==target) clearTarget()
    if(!button || source===button || parent(button.dataset.path!)!==parent(source.dataset.path!)) return
    e.preventDefault()
    e.dataTransfer!.dropEffect='move'
    target=button
    const rect=button.parentElement!.getBoundingClientRect()
    const before=e.clientY<rect.top+rect.height/2
    button.classList.toggle('insert-before',before)
    button.classList.toggle('insert-after',!before)
  })
  tree.addEventListener('drop',e=>{
    if(!source || !target || !target.contains(e.target as Node)) return finish()
    e.preventDefault()
    e.stopPropagation()
    const path=source.dataset.path!,folder=parent(path)
    const names=files(folder)
    const from=names.indexOf(nameOf(path))
    const to=names.indexOf(nameOf(target.dataset.path!))
    const after=target.classList.contains('insert-after')
    finish()
    if(from<0 || to<0) return
    const old=new Map([...tree.querySelectorAll<HTMLElement>('.tree-file')].map(el=>[el.dataset.path,el.getBoundingClientRect().top]))
    names.splice(from,1)
    names.splice(to+Number(after)-Number(from<to),0,nameOf(path))
    localStorage.setItem(key(folder),JSON.stringify(names))
    redraw(folder)
    for(const el of tree.querySelectorAll<HTMLElement>('.tree-file')) {
      const y=old.get(el.dataset.path)
      if(y===undefined) continue
      const delta=y-el.getBoundingClientRect().top
      if(delta) reveal(el,[{translate:'0 '+delta+'px'},{translate:'none'}])
    }
  })
}
