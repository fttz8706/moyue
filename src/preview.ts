import {reveal} from './motion'
export function previewer() {
  const dialog = document.querySelector<HTMLDialogElement>('#preview')!
  const canvas = dialog.querySelector<HTMLElement>('.canvas')!
  const image = dialog.querySelector('img')!
  const scale = dialog.querySelector<HTMLButtonElement>('#scale')!
  let factor = 1
  let gallery:HTMLImageElement[]=[],index=0
  const prev=dialog.querySelector<HTMLButtonElement>('#img-prev')!
  const next=dialog.querySelector<HTMLButtonElement>('#img-next')!
  const count=dialog.querySelector<HTMLElement>('#img-count')!
  function move(by:number) {
    if(!gallery.length) return
    index=(index+by+gallery.length)%gallery.length
    const img=gallery[index]
    image.src=img.src
    image.alt=img.alt
    prev.hidden=next.hidden=count.hidden=gallery.length<=1
    count.textContent=(index+1)+' / '+gallery.length
    origin=img.getBoundingClientRect()
    if(by) origin=canvas.getBoundingClientRect()
  }
  next.onclick=()=>move(1)
  prev.onclick=()=>move(-1)
  dialog.onkeydown=e=>{
    if(e.key==='ArrowLeft' || e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1)}
  }
  let total=0,wait=0
  dialog.addEventListener('wheel',e=>{
    if(e.ctrlKey || e.metaKey){e.preventDefault();zoom(factor*Math.exp(-e.deltaY*.012))}
    else if(factor<=1 && Math.abs(e.deltaX)>Math.abs(e.deltaY)){
      e.preventDefault()
      clearTimeout(wait)
      wait=window.setTimeout(()=>total=0,220)
      total+=e.deltaX
      if(Math.abs(total)>85){move(Math.sign(total));total=NaN}
    }
  },{passive:false})
  function zoom(target:number) {
    const old = factor
    factor = Math.max(0.5,Math.min(6,target))
    const {scrollTop,scrollLeft,clientWidth,clientHeight} = canvas
    const base = Math.min((clientWidth-60)/image.naturalWidth,(clientHeight-60)/image.naturalHeight)
    image.style.width = Math.round(image.naturalWidth*base*factor)+'px'
    scale.textContent = Math.round(factor*100)+'%'
    canvas.scrollLeft = (scrollLeft+clientWidth/2)*factor/old-clientWidth/2
    canvas.scrollTop = (scrollTop+clientHeight/2)*factor/old-clientHeight/2
  }
  dialog.querySelector<HTMLButtonElement>('#in')!.onclick = () => zoom(factor*1.25)
  dialog.querySelector<HTMLButtonElement>('#out')!.onclick = () => zoom(factor/1.25)
  scale.onclick = () => zoom(1)
  dialog.querySelector<HTMLButtonElement>('#close-preview')!.onclick = () => dialog.close()
  canvas.onclick = e => { if(e.target===canvas) dialog.close() }
  image.ondblclick = () => zoom(factor===1 ? 2:1)
  let origin:DOMRect
  image.onload = () => {
    if(!dialog.open || !image.naturalWidth) return
    zoom(1)
    const target = image.getBoundingClientRect()
    const dx = origin.x+origin.width/2-target.x-target.width/2
    const dy = origin.y+origin.height/2-target.y-target.height/2
    reveal(image,[
      {transform:'translate('+dx+'px,'+dy+'px) scale('+Math.min(.96,origin.width/target.width)+')',filter:'blur(5px)',opacity:.4},
      {transform:'none',filter:'blur(0px)',opacity:1}
    ],325)
  }
  window.addEventListener('resize',() => { if (dialog.open) zoom(1) })
  // Drop references to the article before the dialog can be reused.
  dialog.onbeforetoggle = event => {
    if(event.newState!=='closed') return
    clearTimeout(wait)
    total=0
    gallery=[]
    image.removeAttribute('src')
    image.alt=''
  }
  let x=0,y=0
  image.ondragstart = () => false
  image.onpointerdown = e => {
    image.setPointerCapture(e.pointerId)
    x = e.clientX + canvas.scrollLeft
    y = e.clientY + canvas.scrollTop
  }
  image.onpointermove = e => {
    if (image.hasPointerCapture(e.pointerId)) {
      canvas.scrollLeft = x-e.clientX
      canvas.scrollTop = y-e.clientY
    }
  }
  return (img: HTMLImageElement) => {
    const images=[...img.closest('article')!.querySelectorAll('img')].filter(i=>i.naturalWidth && i.offsetWidth)
    index=images.indexOf(img)
    if(index<0) return
    gallery=images
    dialog.showModal()
    move(0)
  }
}
