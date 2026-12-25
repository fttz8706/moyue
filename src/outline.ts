import { icon } from './icons'
import type { Heading } from './render'

export function outline(main:HTMLElement) {
  const nav = document.querySelector<HTMLElement>('#outline')!
  const collapse = document.querySelector<HTMLButtonElement>('#collapse')!
  const progress = document.querySelector<HTMLElement>('.progress div')!
  const percent = document.querySelector<HTMLElement>('#percent')!
  let rows: {heading:Heading, row:HTMLElement}[] = []
  let selected:HTMLElement | undefined
  let offsets:number[] = []
  let dirty = true
  function sync() {
    const max = main.scrollHeight - main.clientHeight
    const rate = max > 0 ? Math.min(100,Math.max(0,Math.round(main.scrollTop*100/max))) : 100
    percent.textContent = rate+'%'
    progress.style.width = rate+'%'
    if (!rows.length) return
    if (dirty) {
      const y = main.getBoundingClientRect().top - main.scrollTop
      offsets = rows.map(({heading}) => heading.element.offsetHeight ? heading.element.getBoundingClientRect().top-y : Infinity)
      dirty = false
    }
    const last = max > 0 && max-main.scrollTop < 2
    const i = Math.max(0,offsets.findLastIndex(y => Number.isFinite(y) && (last || y<=main.scrollTop+66)))
    const next = rows[i].row
    if (next === selected) return
    const distance = selected?.offsetHeight ? selected.getBoundingClientRect().y-next.getBoundingClientRect().y : 0
    next.style.setProperty('--from',Math.max(-72,Math.min(72,distance))+'px')
    selected?.removeAttribute('aria-current')
    next.setAttribute('aria-current','location')
    selected = next
    if (next.offsetHeight) {
      const bounds = nav.getBoundingClientRect()
      const rect = next.getBoundingClientRect()
      if (rect.top < bounds.top || rect.bottom > bounds.bottom) nav.scrollTop += rect.top-bounds.top-bounds.height/2
    }
  }
  let ticket = 0
  function schedule() {
    if (!ticket) ticket = requestAnimationFrame(() => {ticket=0;sync()})
  }
  const resize = () => {dirty=true;schedule()}
  const observer = new ResizeObserver(resize)
  observer.observe(main.firstElementChild!)
  observer.observe(main)
  main.addEventListener('scroll',schedule)
  function set(headings:Heading[],raw:boolean,jump:(element:HTMLElement)=>void) {
    rows = []
    selected = undefined
    dirty = true
    nav.replaceChildren()
    const parents: {level:number,container:HTMLElement}[] = []
    const branches: {button:HTMLButtonElement,sub:HTMLElement}[] = []
    function update() {
      const closed = branches.every(b => b.sub.hidden)
      collapse.replaceChildren(icon(closed ? 'ChevronsUpDown':'ChevronsDownUp',16))
      collapse.title = closed ? '展开全部':'折叠全部'
      collapse.ariaLabel = collapse.title
    }
    function toggle(b:typeof branches[number],closed:boolean) {
      b.sub.hidden = closed
      b.button.ariaExpanded = String(!closed)
    }
    collapse.onclick = () => {
      const close = branches.some(b => !b.sub.hidden)
      branches.forEach(b => toggle(b,close))
      update()
    }
    headings.forEach((heading,i) => {
      while (parents.length && parents.at(-1)!.level >= heading.level) parents.pop()
      const host = parents.at(-1)?.container || nav
      const row = document.createElement('div')
      row.className = 'toc-row'
      row.style.setProperty('--indent',String(parents.length))
      const hasChildren = headings[i+1]?.level > heading.level
      const sub = document.createElement('div')
      if (hasChildren) {
        const button = document.createElement('button')
        button.className = 'twist'
        button.ariaLabel = '折叠或展开 '+heading.title
        button.append(icon('ChevronDown',14))
        const branch = {button,sub}
        branches.push(branch)
        button.ariaExpanded = 'true'
        button.onclick = () => {toggle(branch,!sub.hidden); update()}
        row.append(button)
      } else {
        const dot = document.createElement('span')
        dot.className = 'toc-dot'
        row.append(dot)
      }
      const button = document.createElement('button')
      button.className = 'toc-link'
      button.textContent = heading.title
      button.title = heading.title
      button.onclick = () => jump(heading.element)
      row.append(button)
      host.append(row)
      if (hasChildren) {
        host.append(sub)
        parents.push({level:heading.level,container:sub})
      }
      rows.push({heading,row})
    })
    collapse.hidden = !branches.length
    if (!headings.length) {
      const message = document.createElement('div')
      message.className = 'empty'
      message.textContent = raw ? '文本模式下不显示大纲' : '此文档没有标题'
      nav.append(message)
    }
    nav.scrollTop = 0
    update()
    sync()
  }
  return {set,resize}
}
