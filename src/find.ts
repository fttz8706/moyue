import {unfold} from './reading'
import type { Command } from '../native/shared'

export function initFind(main: HTMLElement, article:HTMLElement) {
  const box = document.querySelector<HTMLElement>('#find')!
  const input = box.querySelector('input')!
  const count = box.querySelector('output')!
  const matchCase = box.querySelector('button')!
  let ranges:Range[] = []
  let index = -1
  let timer = 0
  const reset = () => {
    CSS.highlights.delete('found')
    CSS.highlights.delete('current')
    ranges = []
    index = -1
    count.textContent = ''
    clearTimeout(timer)
  }
  function close() {
    reset()
    box.hidden = true
    main.focus({preventScroll:true})
  }
  function step(by:number) {
    if (!ranges.length) return
    index = (index + by + ranges.length) % ranges.length
    const range = ranges[index]
    CSS.highlights.set('current',new Highlight(range))
    count.textContent = (index+1)+' / '+ranges.length+(ranges.length >= 10000 ? '+' : '')
    const parent = range.startContainer.parentElement!
    unfold(parent)
    for (let el = parent.closest('details'); el; el = el.parentElement?.closest('details') ?? null)
      el.open = true
    const rect = range.getBoundingClientRect()
    const frame = main.getBoundingClientRect()
    if (rect.top < frame.top+56 || rect.bottom > frame.bottom-28)
      main.scrollTop += rect.top-frame.top-frame.height*0.4
    const scroll = parent.closest('pre code, .table-scroll')
    if (scroll) {
      const bounds = scroll.getBoundingClientRect()
      if (rect.right > bounds.right || rect.left < bounds.left) scroll.scrollLeft += rect.left-bounds.left-30
    }
  }
  function search() {
    reset()
    const term = input.value
    if (box.hidden || !term) return
    const expr = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),matchCase.ariaPressed==='true'?'gu':'giu')
    // Join adjacent text nodes in each block to allow matches across bold, links and code tokens.
    const walker = document.createTreeWalker(article,NodeFilter.SHOW_TEXT)
    let active:Element | null = null
    let parts:{node:Text,start:number}[] = []
    let string = ''
    function flush() {
      let j = 0
      for (const hit of string.matchAll(expr)) {
        if (ranges.length >= 10000) break
        const start = hit.index
        const end = start + hit[0].length
        while (parts[j+1] && parts[j+1].start <= start) j++
        const r = new Range()
        r.setStart(parts[j].node,start-parts[j].start)
        while (parts[j+1] && parts[j+1].start < end) j++
        r.setEnd(parts[j].node,end-parts[j].start)
        ranges.push(r)
      }
      parts = []
      string = ''
    }
    let node:Node | null
    while ((node = walker.nextNode()) && ranges.length < 10000) {
      const p = node.parentElement!
      if (p.closest('button, .code-head, .katex-mathml') || !node.nodeValue) continue
      const block = p.closest('h1,h2,h3,h4,h5,h6,p,pre,td,th,li,summary,div,blockquote,article')
      if (block !== active) flush()
      active = block
      parts.push({node:node as Text,start:string.length})
      string += node.nodeValue
    }
    flush()
    if (!ranges.length) {count.textContent='无匹配'; return}
    CSS.highlights.set('found',new Highlight(...ranges))
    step(1)
  }
  function command(cmd:Command) {
    if (cmd === 'find' || box.hidden) {
      const sel = window.getSelection()
      const text = sel?.toString().trim()
      if (text && text.length < 150 && !text.includes('\n') && article.contains(sel!.anchorNode)) input.value = text
      box.hidden = false
      input.focus()
      input.select()
      search()
    } else step(cmd === 'prev' ? -1 : 1)
  }
  matchCase.onclick = () => {
    matchCase.ariaPressed = String(matchCase.ariaPressed !== 'true')
    search()
    input.focus()
  }
  input.oninput = () => {
    reset()
    timer = window.setTimeout(search,85)
  }
  input.onkeydown = e => {
    if (e.key==='Enter' && !e.isComposing) {e.preventDefault(); step(e.shiftKey ? -1 : 1)}
  }
  box.querySelector<HTMLButtonElement>('#close-find')!.onclick = close
  function locate(term:string,nth:number) {
    box.hidden=false
    matchCase.ariaPressed='false'
    input.value=term
    search()
    if (nth && nth<ranges.length) step(nth)
    return Boolean(ranges.length)
  }
  return {locate,close,search,command,visible:() => !box.hidden}
}
