import {blockKey,blockLimit,type Signature} from './block-diff'
import {excerpt,type Excerpt} from './excerpt-diff'

export type Snapshot=Signature & {excerpts?:Excerpt[]}
export type Blocks={
  snapshot:Snapshot
  targets:HTMLElement[]
  // A diagram or a broken image may be replaced asynchronously. Its top-level
  // slot remains stable for this rendered page.
  slots:number[]
}

// Collect once on the sanitized fragment, before controls, table wrappers,
// blob URLs and lazy diagram rendering can affect the comparison.
export function documentBlocks(fragment:DocumentFragment,source:string):Blocks {
  const keys:number[]=[],targets:HTMLElement[]=[],slots:number[]=[],excerpts:Excerpt[]=[]
  const broad=()=>({snapshot:{keys:[blockKey(source.replace(/\r\n?/g,'\n').trimEnd())],coarse:true},targets:[],slots:[]})
  if(fragment.childElementCount>blockLimit) return broad()
  let budget=64000,slot=-1
  function add(element:HTMLElement,prefix='') {
    keys.push(blockKey(prefix+element.outerHTML,element instanceof HTMLHeadingElement))
    targets.push(element)
    slots.push(slot)
    if(budget>0) {
      const parts=element instanceof HTMLTableRowElement
        ? Array.from(element.cells,cell=>cell.textContent?.trim()||'')
        : [(element.textContent || element.querySelector('img')?.alt || '').trim()]
      const sample=excerpt(element.tagName,parts)
      excerpts.push(sample)
      budget-=sample.text.length
    }
  }
  // Avoid materializing a live NodeList and a DOMTokenList for every
  // paragraph. Keep serializing the sanitized HTML for the existing keys.
  for(let node=fragment.firstChild;node;node=node.nextSibling) {
    if(!(node instanceof HTMLElement)) {
      if(node.textContent?.trim()) return broad()
      continue
    }
    slot++
    if(node.className==='empty-doc') continue
    if(node instanceof HTMLTableElement && node.rows.length) {
      if(node.caption) add(node.caption)
      for(const row of node.rows) {
        add(row,row.parentElement!.tagName)
        if(keys.length>blockLimit) return broad()
      }
    } else if((node.tagName==='OL'||node.tagName==='UL') && node.childElementCount) {
      const prefix=node.tagName+(node.getAttribute('start')||'')+(node.hasAttribute('reversed')?'r':'')
      for(const child of node.children) {
        if(child instanceof HTMLElement) add(child,prefix)
        if(keys.length>blockLimit) return broad()
      }
    } else add(node)
    if(keys.length>blockLimit) return broad()
  }
  return {snapshot:{keys,excerpts},targets,slots}
}
