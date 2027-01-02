// Keep a native scroll range, but only mount the rows near the viewport.
// Small lists keep their original layout and full tab order.
export function rowWindow(host:HTMLElement, create:(index:number)=>HTMLElement,
  {threshold=200,height=34,compactHeight=30,key}:{
    threshold?:number,height?:number,compactHeight?:number,key?:(i:number)=>string|undefined
  }={}) {
  const compact=matchMedia('(max-height:680px)')
  let length=0,step=0,start=0,end=0
  const pad=()=>{
    const spacer=document.createElement('div')
    spacer.ariaHidden='true'
    return spacer
  }
  const top=pad(),bottom=pad()
  const mounted=new Map<number,HTMLElement>()
  const keys=new WeakMap<HTMLElement,string>()
  function resizeSpacers() {
    top.style.height=start*step+'px'
    bottom.style.height=(length-end)*step+'px'
  }
  function render(offset=host.scrollTop,force=false) {
    const first=step ? Math.floor(offset/step) : 0
    const size=step ? Math.ceil(host.clientHeight/step)+1 : length
    if(!force && (start===0 || first>=start+4) && (end===length || first+size<=end-4)) return
    const overscan=12
    end=step?Math.min(length,first+size+overscan):length
    start=step?Math.max(0,Math.min(first-overscan,end-size-overscan)):0
    if(force) {
      if(step && key && top.parentNode===host) {
        // Expanding one folder changes the following row numbers, but not the
        // file buttons themselves. Keep those nodes, their focus and icons.
        const byKey=new Map<string,number>()
        for(let i=start;i<end;i++) {
          const id=key(i)
          if(id) byKey.set(id,i)
        }
        const old=[...mounted.values()]
        mounted.clear()
        for(const el of old) {
          const index=byKey.get(keys.get(el)??'')
          if(index===undefined) el.remove()
          else {
            mounted.set(index,el)
            el.dataset.index=String(index)
          }
        }
      } else {
        host.replaceChildren()
        mounted.clear()
        if(step) host.append(top,bottom)
      }
    }
    for(const [index,row] of mounted) {
      if(index<start || index>=end) {
        row.remove()
        mounted.delete(index)
      }
    }
    if(step) resizeSpacers()
    // Retain intersecting rows on scroll. In particular, don't detach the focused button.
    let next:HTMLElement|null=step?bottom:null
    for(let i=end-1;i>=start;i--) {
      let row=mounted.get(i)
      if(!row) {
        row=create(i)
        row.dataset.index=String(i)
        const id=key?.(i)
        if(id) keys.set(row,id)
        mounted.set(i,row)
      }
      if(row.parentNode!==host || row.nextSibling!==next) host.insertBefore(row,next)
      next=row
    }
    if(force) host.scrollTop=offset
  }
  function reset(count:number) {
    const offset=host.scrollTop
    length=count
    step=count>threshold ? (compact.matches?compactHeight:height) : 0
    host.classList.toggle('windowed',!!step)
    if(step) host.style.setProperty('--row-height',step+'px')
    render(offset,true)
  }
  function reveal(index:number) {
    if(index<0 || index>=length) return
    if(step && !mounted.has(index)) {
      host.scrollTop=index*step-host.clientHeight/2
      render()
    }
    const row=mounted.get(index)
    row?.scrollIntoView({block:'nearest'})
    return row
  }
  host.addEventListener('scroll',()=>{if(step)render()},{passive:true})
  new ResizeObserver(()=>{if(step)render()}).observe(host)
  compact.onchange=()=>{
    if(!step) return
    const first=host.scrollTop/step
    step=compact.matches?compactHeight:height
    host.style.setProperty('--row-height',step+'px')
    // The visible rows may still be inside the overscan, so render() can
    // return early. Resize both spacers before the browser clamps scrollTop.
    resizeSpacers()
    host.scrollTop=first*step
    const focused=document.activeElement
    if(focused && host.contains(focused)) focused.scrollIntoView({block:'nearest'})
    render()
  }
  return {reset,reveal,row:(index:number)=>mounted.get(index)}
}
