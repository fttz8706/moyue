import {el} from './ui'
import {visiblePassages} from './text-index'

export function excerptText(article:HTMLElement,range:Range) {
  const lines:string[]=[]
  let length=0
  for(const {text} of visiblePassages(article,range)) {
    length+=text.length
    if(length>10000) return
    lines.push(text)
  }
  return lines.join('\n').trim()
}

// Place the tools next to the line the reader sees. Multi-line selections can span
// more than a viewport, so the union rectangle alone is not a useful anchor.
export function placeSelection(bar:HTMLElement, range:Range, main:HTMLElement) {
  const frame=main.getBoundingClientRect()
  const visible=[...range.getClientRects()].filter(b=>b.width>0 && b.height>0 &&
    b.bottom>frame.top && b.top<frame.bottom && b.right>frame.left && b.left<frame.right)
  if(!visible.length) {bar.hidden=true;return}
  const first=visible[0], last=visible.at(-1)!
  bar.hidden=false
  const width=bar.offsetWidth,height=bar.offsetHeight
  const gap=13
  const start=range.startContainer.parentElement?.closest('p,li,blockquote')
  const heading=start?.previousElementSibling
  const headingAbove=heading && /^H[1-6]$/.test(heading.tagName) &&
    heading.getBoundingClientRect().bottom>first.top-height-gap
  const above=first.top-frame.top
  const below=frame.bottom-last.bottom
  const under=(above<height+gap || headingAbove) && below>=height+gap
  const anchor=under?last:first
  const line=visible.filter(b=>Math.abs(b.top-anchor.top)<4)
  const middle=(Math.max(...line.map(b=>b.right))+Math.min(...line.map(b=>b.left)))/2
  const leftBound=frame.width>width+16 ? frame.left+8 : 8
  const rightBound=frame.width>width+16 ? frame.right-8 : innerWidth-8
  const x=Math.max(leftBound,Math.min(rightBound-width,middle-width/2))
  let y=under?last.bottom+gap:first.top-height-gap
  if(y<frame.top+4 && last.bottom+gap+height<innerHeight-6) y=last.bottom+gap
  y=Math.max(6,Math.min(innerHeight-height-6,y))
  bar.dataset.side=y>=last.bottom?'below':y+height<=first.top?'above':'inside'
  bar.style.left=Math.round(x)+'px'
  bar.style.top=Math.round(y)+'px'
  bar.style.setProperty('--pointer',Math.max(21,Math.min(width-21,middle-x))+'px')
}

export function marker(color:string,title:string) {
  const button=el('button','','marker')
  button.dataset.color=color
  button.title=title
  button.ariaLabel=title
  // The pen is drawn entirely in CSS so the nib and barrel can share the highlight colour.
  const pen=el('span','','pen')
  pen.ariaHidden='true'
  pen.append(el('i','','nib'),el('i','','neck'),el('i','','barrel'))
  button.append(pen)
  return button
}
