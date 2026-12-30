import {$} from './ui'

export function columns() {
  const toggle=$<HTMLButtonElement>('#toggle-outline')
  const panel=$('#outline-panel')
  toggle.onclick=()=>{
    const open=panel.hidden
    panel.hidden=!open
    toggle.ariaExpanded=String(open)
    toggle.title=open?'收起文档大纲':'展开文档大纲'
  }
  for(const side of [$('#sidebar'),panel]) {
    const handle=side.querySelector<HTMLElement>('.resize')!
    const key='moyue.width.'+side.id
    const sign=side===panel?-1:1
    const minimum=side===panel?152:190
    // CSS also reserves room for the document when both panels are visible.
    const maximum=()=>Math.round(Math.min(innerWidth*.36,520,side===panel?
      side.parentElement!.clientWidth-300:innerWidth-460))
    function describe() {
      const width=side.offsetWidth
      if(!width) return
      handle.ariaValueMin=String(Math.min(minimum,width))
      handle.ariaValueMax=String(Math.max(width,maximum()))
      handle.ariaValueNow=String(width)
      handle.ariaValueText=width+' 像素'
    }
    const observer=new ResizeObserver(describe)
    observer.observe(side)
    observer.observe(side.parentElement!)
    function resize(width:number) {
      const value=Math.round(Math.max(minimum,Math.min(width,innerWidth*.36,520)))
      side.style.width=value+'px'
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
      if(e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      if(!['ArrowLeft','ArrowRight'].includes(e.key)) return
      e.preventDefault()
      resize(side.offsetWidth+sign*(e.key==='ArrowRight'?12:-12))
      save()
    }
    handle.ondblclick=()=>{side.style.width='';localStorage.removeItem(key)}
  }
}
