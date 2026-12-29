import {$} from './ui'
import {prefs} from './appearance'

// Keep the draggable title bar in the layout and in the tab order. Only its
// paint changes, so neither hiding it nor reaching it moves the current line.
export function focusTools(main:HTMLElement) {
  const bar=$('#focus-tools')
  let listening:AbortController|undefined,timer=0
  return (on:boolean)=>{
    listening?.abort()
    clearTimeout(timer)
    bar.classList.remove('quiet')
    if(!on) return
    listening=new AbortController()
    const options={signal:listening.signal,capture:true}
    let pressing=false,composing=false
    function wake() {
      if(bar.classList.contains('quiet')) bar.classList.remove('quiet')
      clearTimeout(timer)
      timer=window.setTimeout(()=>{
        if(pressing || composing || bar.matches(':hover,:focus-within') ||
          (document.activeElement!==main && document.activeElement!==document.body) ||
          !getSelection()?.isCollapsed || document.querySelector('dialog[open],:popover-open,#menu:not([hidden]),#find:not([hidden])')) return
        bar.classList.add('quiet')
      },2400)
    }
    for(const event of ['pointermove','keydown','focusin','focusout','selectionchange'])
      document.addEventListener(event,wake,options)
    bar.addEventListener('pointerleave',wake,options)
    document.addEventListener('pointerdown',()=>{pressing=true;wake()},options)
    function release() {pressing=false;wake()}
    for(const event of ['pointerup','pointercancel']) window.addEventListener(event,release,options)
    window.addEventListener('blur',release,{signal:listening.signal})
    document.addEventListener('compositionstart',()=>{composing=true;wake()},options)
    document.addEventListener('compositionend',()=>{composing=false;wake()},options)
    wake()
  }
}

// A few hit tests near the reading line also work for very long documents.
// Keep the last visible block when the line falls in a margin.
export function paragraphFocus(main:HTMLElement) {
  let article:HTMLElement|undefined,current:HTMLElement|undefined,ticket=0
  function mark(next?:HTMLElement) {
    if(current===next) return
    current?.removeAttribute('data-reading')
    current=next
    current?.setAttribute('data-reading','')
    main.classList.toggle('tracking-passage',!!current)
  }
  function block(el:Element|null) {
    if(!el || !article?.contains(el)) return
    return el.closest<HTMLElement>('article > :is(p,blockquote,pre,.table-box,details,figure,.markdown-alert),article > :is(ul,ol) > li')
  }
  function sync() {
    ticket=0
    if(!article || !prefs.paragraphFocus || !main.clientHeight) return
    const frame=main.getBoundingClientRect(),box=article.getBoundingClientRect()
    const x=box.left+Math.min(48,box.width/2),y=frame.top+Math.min(126,frame.height*.24)
    for(const dy of [0,22,46,-22,76,-46,110]) {
      if(y+dy>=frame.bottom) continue
      const next=block(document.elementFromPoint(x,y+dy))
      if(next) return mark(next)
    }
    const rect=current?.getBoundingClientRect()
    if(!rect?.height || rect.bottom<frame.top || rect.top>frame.bottom) mark()
  }
  function schedule() {
    if(!ticket && prefs.paragraphFocus && article) ticket=requestAnimationFrame(sync)
  }
  const size=new ResizeObserver(schedule)
  function reset() {
    size.disconnect()
    mark()
    if(!article || !prefs.paragraphFocus) return
    size.observe(article)
    size.observe(main)
    schedule()
  }
  new MutationObserver(reset).observe(document.documentElement,{attributes:true,attributeFilter:['data-paragraph-focus']})
  main.addEventListener('scroll',schedule,{passive:true})
  main.addEventListener('click',e=>{
    if(!prefs.paragraphFocus || !getSelection()?.isCollapsed || (e.target as Element).closest('a,button,summary')) return
    const next=block(e.target as Element)
    if(next) {
      cancelAnimationFrame(ticket)
      ticket=0
      mark(next)
    }
  })
  return {set(next?:HTMLElement){article=next;reset()}}
}
