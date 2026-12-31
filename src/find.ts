import {unfold} from './reading'
import type {TextIndex} from './text-index'
import type { Command } from '../native/shared'

export function initFind(main:HTMLElement,article:()=>HTMLElement,indexed:()=>TextIndex,reference=false) {
  const template=document.querySelector<HTMLElement>('#find')!
  const box=reference?template.cloneNode(true) as HTMLElement:template
  const prefix=reference?'reference-':''
  const toggle=document.querySelector<HTMLElement>(reference?'#find-reference':'header [data-action=find]')!
  if(reference) {
    box.id=prefix+'find'
    box.ariaLabel='查找右栏'
    for(const node of box.querySelectorAll<HTMLElement>('[id]')) node.id=prefix+node.id
    main.before(box)
  }
  toggle.setAttribute('aria-controls',box.id)
  toggle.ariaExpanded='false'
  const input = box.querySelector('input')!
  if(reference) input.placeholder=input.ariaLabel='查找右栏'
  const count = box.querySelector('output')!
  const matchCase = box.querySelector('button')!
  let ranges:Range[] = []
  let index = -1
  let following=false
  const layout=new ResizeObserver(()=>{
    if(following) requestAnimationFrame(()=>{
      if(following && ranges[index]?.startContainer.isConnected && main.clientHeight) reveal(ranges[index])
    })
  })
  // Follow a search jump through a reflow. Once the reader scrolls or
  // interacts with the document, its normal paragraph anchor takes over.
  const release=()=>{following=false}
  for(const event of ['wheel','pointerdown','keydown']) main.addEventListener(event,release,{passive:true})
  const reset = () => {
    CSS.highlights.delete(prefix+'found')
    CSS.highlights.delete(prefix+'current')
    ranges = []
    index = -1
    count.textContent = ''
  }
  function close(focus=true) {
    reset()
    box.hidden = true
    layout.disconnect()
    following=false
    toggle.ariaExpanded='false'
    if(focus) main.focus({preventScroll:true})
  }
  function step(by:number,move=true) {
    if (!ranges.length) return
    index = (index + by + ranges.length) % ranges.length
    const range = ranges[index]
    CSS.highlights.set(prefix+'current',new Highlight(range))
    count.textContent = (index+1)+' / '+ranges.length+(ranges.length >= 10000 ? '+' : '')
    if(!move) return
    const parent = range.startContainer.parentElement!
    unfold(parent)
    for (let el = parent.closest('details'); el; el = el.parentElement?.closest('details') ?? null)
      el.open = true
    following=true
    reveal(range)
  }
  function reveal(range:Range) {
    const parent=range.startContainer.parentElement!
    const rect = range.getBoundingClientRect()
    if(!rect.height) return
    const frame = main.getBoundingClientRect()
    if (rect.top < frame.top+56 || rect.bottom > frame.bottom-28)
      main.scrollTop += rect.top-frame.top-frame.height*0.4
    const scroll = parent.closest('pre code, .table-scroll')
    if (scroll) {
      const bounds = scroll.getBoundingClientRect()
      if (rect.right > bounds.right || rect.left < bounds.left) scroll.scrollLeft += rect.left-bounds.left-30
    }
  }
  function search(at=0,scroll=true) {
    reset()
    const term = input.value
    if (box.hidden || !term) return
    const expr = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),matchCase.ariaPressed==='true'?'gu':'giu')
    ranges=indexed().matches(expr,10000)
    if (!ranges.length) {count.textContent='无匹配'; return}
    CSS.highlights.set(prefix+'found',new Highlight(...ranges))
    step(1+Math.max(0,Math.min(at,ranges.length-1)),scroll)
  }
  function show() {
    box.hidden=false
    layout.observe(main)
    toggle.ariaExpanded='true'
  }
  function command(cmd:Command) {
    if (cmd === 'find' || box.hidden) {
      const sel = window.getSelection()
      const text = sel?.toString().trim()
      const selected=text && text.length<150 && !text.includes('\n') && article().contains(sel!.anchorNode)
      if(selected) input.value=text
      const at=selected?0:index
      show()
      input.focus()
      input.select()
      search(at)
    } else step(cmd === 'prev' ? -1 : 1)
  }
  matchCase.onclick = () => {
    matchCase.ariaPressed = String(matchCase.ariaPressed !== 'true')
    search()
    input.focus()
  }
  input.oninput = event => { if(!(event as InputEvent).isComposing) search() }
  input.addEventListener('compositionend',()=>search())
  input.onkeydown = e => {
    if (e.key==='Enter' && !e.isComposing) {e.preventDefault(); step(e.shiftKey ? -1 : 1)}
  }
  box.querySelector<HTMLButtonElement>('#'+prefix+'close-find')!.onclick=()=>close()
  for(const button of box.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    button.onclick=event=>{
      event.stopPropagation()
      step(button.dataset.action==='prev'?-1:1)
      input.focus()
    }
  }
  function locate(term:string,nth:number) {
    show()
    matchCase.ariaPressed='false'
    input.value=term
    search()
    if (nth && nth<ranges.length) step(nth)
    return Boolean(ranges.length)
  }
  const state=()=>({term:input.value,match:matchCase.ariaPressed,index,following,visible:!box.hidden})
  function restore(saved:ReturnType<typeof state>) {
    close(false)
    input.value=saved.term
    matchCase.ariaPressed=saved.match
    if(saved.visible) {following=saved.following;show();search(saved.index,false)}
  }
  return {locate,close,search,command,state,restore,refresh:()=>search(index,false),visible:() => !box.hidden}
}
