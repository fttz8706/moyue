import {t} from '../shared/i18n'
import {literalMatches,type MatchOptions} from '../shared/matches'
import {unfold} from './reading'
import type {TextIndex} from './text-index'
import type { Command } from '../native/shared'

export function initFind(main: HTMLElement, article:()=>HTMLElement,indexed:()=>TextIndex) {
  const box = document.querySelector<HTMLElement>('#find')!
  const input = box.querySelector('input')!
  const count = box.querySelector('output')!
  const matchCase = box.querySelector<HTMLButtonElement>('#case')!
  const wholeWord=box.querySelector<HTMLButtonElement>('#whole-word')!
  let ranges:Range[] = []
  let index = -1
  const reset = () => {
    CSS.highlights.delete('found')
    CSS.highlights.delete('current')
    ranges = []
    index = -1
    count.textContent = ''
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
    ranges=indexed().matches(term,{matchCase:matchCase.ariaPressed==='true',wholeWord:wholeWord.ariaPressed==='true'},10000)
    if (!ranges.length) {count.textContent=t('无匹配'); return}
    CSS.highlights.set('found',new Highlight(...ranges))
    step(1)
  }
  function command(cmd:Command) {
    if (cmd === 'find' || box.hidden) {
      const sel = window.getSelection()
      const text = sel?.toString().trim()
      if (text && text.length < 150 && !text.includes('\n') && article().contains(sel!.anchorNode)) input.value = text
      box.hidden = false
      input.focus()
      input.select()
      search()
    } else step(cmd === 'prev' ? -1 : 1)
  }
  for(const option of [matchCase,wholeWord]) option.onclick = () => {
    option.ariaPressed = String(option.ariaPressed !== 'true')
    search()
    input.focus()
  }
  input.oninput = event => { if(!(event as InputEvent).isComposing) search() }
  input.addEventListener('compositionend',search)
  input.onkeydown = e => {
    if (e.key==='Enter' && !e.isComposing) {e.preventDefault(); step(e.shiftKey ? -1 : 1)}
  }
  box.querySelector<HTMLButtonElement>('#close-find')!.onclick = close
  function locate(term:string,nth:number,options:MatchOptions,markdown?:string) {
    box.hidden=false
    matchCase.ariaPressed=String(options.matchCase===true)
    wholeWord.ariaPressed=String(options.wholeWord===true)
    input.value=term
    search()
    if(nth>=ranges.length) return false
    // Search in Files includes link targets, metadata and formatting. When
    // their matches shift the ordinal, show the exact occurrence in source.
    if(markdown!==undefined) {
      let count=0
      for(const _ of literalMatches(markdown,term,options)) if(++count>ranges.length) return false
      if(count!==ranges.length) return false
    }
    if(nth) step(nth)
    return true
  }
  return {locate,close,search,command,visible:() => !box.hidden}
}
