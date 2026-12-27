import {t} from '../shared/i18n'
import {$} from './ui'

export function columns() {
  const toggle=$<HTMLButtonElement>('#toggle-outline')
  const panel=$('#outline-panel')
  function show(open=true) {
    panel.hidden=!open
    toggle.ariaExpanded=String(open)
    toggle.title=open?t('收起文档大纲'):t('展开文档大纲')
  }
  toggle.onclick=()=>show(panel.hidden)
  for(const side of [$('#sidebar'),panel]) {
    const handle=side.querySelector<HTMLElement>('.resize')!
    const key='moyue.width.'+side.id
    const sign=side===panel?-1:1
    function resize(width:number) {
      const value=Math.round(Math.max(side===panel?152:190,Math.min(width,innerWidth*.36,520)))
      side.style.width=value+'px'
      handle.setAttribute('aria-valuenow',String(value))
    }
    const saved=Number(localStorage.getItem(key))
    if(saved) resize(saved)
    const save=()=>localStorage.setItem(key,String(side.offsetWidth))
    handle.onpointerdown=e=>{
      if(e.button!==0) return
      handle.setPointerCapture(e.pointerId)
      const width=side.offsetWidth
      handle.onpointermove=move=>resize(width+sign*(move.clientX-e.clientX))
      handle.onlostpointercapture=()=>{handle.onpointermove=null;save()}
    }
    handle.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key)) return
      e.preventDefault()
      resize(side.offsetWidth+sign*(e.key==='ArrowRight'?12:-12))
      save()
    }
    handle.ondblclick=()=>{side.style.width='';localStorage.removeItem(key)}
  }
  return show
}
