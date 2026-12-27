import {t} from '../../shared/i18n'
import {control,el} from '../ui'
import {icon} from '../icons'

type Choice = 'save'|'discard'|'cancel'|'copy'|'confirm'
type Option = [Choice,string]

function sheet(title:string,details:string) {
  const dialog=el('dialog','','write-dialog')
  dialog.ariaLabel=title
  const heading=el('h2',title)
  const actions=el('div','','write-actions')
  dialog.append(heading)
  if(details) dialog.append(el('p',details))
  dialog.append(actions)
  return {dialog,actions}
}

export function confirmEdit(root:HTMLElement,title:string,details:string,buttons:Option[]) {
  return new Promise<Choice>(resolve=>{
    const {dialog,actions}=sheet(title,details)
    dialog.id='edit-confirm'
    const picture=el('div','','write-symbol')
    picture.append(icon('FileText',23))
    dialog.prepend(picture)
    for(const [value,label] of buttons) {
      const b=el('button',label)
      b.dataset.choice=value
      b.onclick=()=>dialog.close(value)
      if(value==='save' || value==='copy' || value==='confirm') {
        b.className='write-primary'
        b.autofocus=true
      }
      actions.append(b)
    }
    dialog.onclose=()=>{
      dialog.remove()
      resolve(dialog.returnValue as Choice ||'cancel')
    }
    root.append(dialog)
    dialog.showModal()
  })
}

type Field = {label:string,value:string,hint?:string,max?:number}

function fields(root:HTMLElement,title:string,items:Field[],details='',initial=0) {
  return new Promise<string[]|null>(resolve=>{
    const {dialog,actions}=sheet(title,details)
    dialog.id='edit-insert'
    const form=el('form')
    const inputs=items.map(({label,value,hint,max},index)=>{
      const wrap=el('label',label)
      const input=el('input')
      input.autocomplete='off'
      input.spellcheck=false
      input.ariaLabel=label
      input.value=value
      input.placeholder=hint||''
      if(max) {
        input.type='number'
        input.min='1'
        input.max=String(max)
      }
      input.required=true
      input.autofocus=index===initial
      wrap.append(input)
      form.append(wrap)
      return input
    })
    const cancel=el('button',t('取消'))
    cancel.type='button'
    cancel.onclick=()=>dialog.close()
    const insert=el('button',t('插入'),'write-primary')
    insert.type='submit'
    actions.append(cancel,insert)
    form.append(actions)
    form.onsubmit=e=>{
      e.preventDefault()
      const invalid=inputs.find(i=>!i.value.trim())
      if(invalid) {invalid.focus();return}
      dialog.close('insert')
    }
    dialog.append(form)
    dialog.onclose=()=>{
      dialog.remove()
      resolve(dialog.returnValue==='insert'?inputs.map(i=>i.value):null)
    }
    root.append(dialog)
    dialog.showModal()
    inputs[initial].select()
  })
}

export async function linkDialog(root:HTMLElement,text:string) {
  const url=/^https?:\/\/\S+$/i.test(text)?text:''
  return fields(root,t('插入链接'),[
    {label:t('显示文字'),value:url?'':text.replace(/\r?\n/g,' '),hint:t('链接名称')},
    {label:t('地址'),value:url,hint:t('https:// 或相对路径')}
  ],'',text && !url?1:0)
}

export function tableDialog(root:HTMLElement,text:string) {
  const rows=text.split('\n')
  const width=rows.reduce((n,r)=>Math.max(n,r.split('\t').length),1)
  return fields(root,t('插入表格'),[
    {label:t('列数'),value:String(text?Math.max(2,width):3),max:20},
    {label:t('正文行数'),value:String(text?Math.max(1,rows.length-1):2),max:200}
  ],t('首行为表头。选中的文字按换行和制表符分列。'))
}

export function popup(root:HTMLElement,button:HTMLButtonElement,cls:string,content:()=>HTMLElement,focus=false) {
  const panel=el('div','','edit-popup floating '+cls)
  panel.popover='auto'
  button.setAttribute('aria-haspopup','true')
  button.ariaExpanded='false'
  button.popoverTargetElement=panel
  panel.onbeforetoggle=e=>{
    const open=e.newState==='open'
    button.ariaExpanded=String(open)
    if(!open) return
    panel.replaceChildren(content())
    requestAnimationFrame(()=>{
      if(!panel.matches(':popover-open')) return
      const rect=button.getBoundingClientRect()
      panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,rect.left))+'px'
      panel.style.top=rect.bottom+7+'px'
      if(focus) panel.querySelector('button')?.focus({preventScroll:true})
    })
  }
  panel.onkeydown=e=>{
    if(e.key==='Escape') {panel.hidePopover();button.focus();e.stopPropagation()}
    if(!['ArrowUp','ArrowDown'].includes(e.key) || e.target instanceof HTMLInputElement) return
    const list=[...panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    if(!list.length) return
    const at=list.indexOf(document.activeElement as HTMLButtonElement)
    list[(at+list.length+(e.key==='ArrowDown'?1:-1))%list.length].focus()
    e.preventDefault()
    e.stopPropagation()
  }
  root.append(panel)
}

export function dismissPopup(root:HTMLElement) {
  root.querySelector<HTMLElement>(':popover-open')?.hidePopover()
}

export function closeButton(run:()=>void) {return control('X',t('关闭提示'),run,14)}
