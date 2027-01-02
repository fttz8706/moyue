import {locateQuote,type QuoteAnchor} from './quote-anchor'

// Offsets are UTF-16 code units, as in DOM Range and the saved 2.0 annotations.
// Find and annotations must both skip the reader's controls and the hidden MathML.
type Part = {node:Text,at:number,block:number}
// Store line positions without copying passages into the reading history.
export type Paragraph = {block:number,offset:number,length:number,hash:number,before:number,after:number}
function fingerprint(text:string,from:number,to:number) {
  let hash=2166136261
  for(let i=Math.max(0,from),end=Math.min(to,text.length);i<end;i++)
    hash=Math.imul(hash^text.charCodeAt(i),16777619)
  return hash>>>0
}
const groups=new Set('h1 h2 h3 h4 h5 h6 p pre td th li summary div blockquote article'.split(' '))
const blockSelector=Array.from(groups).join(',')

// Reading aloud and image excerpts use only the visible part of the chosen
// range. Keep the persistent search/annotation offsets independent of folds.
type Fragment={node:Text,at:number}
function passage(text:string,parts:Fragment[]) {
  function range(start:number,end:number) {
    const first=parts.findLast(part=>part.at<=start)!
    const last=parts.findLast(part=>part.at<end)!
    const r=new Range()
    r.setStart(first.node,start-first.at)
    r.setEnd(last.node,end-last.at)
    return r
  }
  return {text,range}
}

export function* visiblePassages(article:HTMLElement,selection?:Range) {
  if(selection && (selection.collapsed || !article.contains(selection.commonAncestorContainer))) return
  const walk=document.createTreeWalker(article,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
    acceptNode(node) {
      if(selection && !selection.intersectsNode(node)) return NodeFilter.FILTER_REJECT
      if(node instanceof Text) return NodeFilter.FILTER_ACCEPT
      const el=node as Element
      if(el.matches('button,.code-head,.katex-mathml,[hidden],[aria-hidden=true],.folded,pre.closed code,details:not([open]) > :not(summary)'))
        return NodeFilter.FILTER_REJECT
      return el.localName==='br'?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP
    }
  })
  let active:Element|null=null,text='',parts:Fragment[]=[]
  for(let node=walk.nextNode();node;node=walk.nextNode()) {
    const parent=node.parentElement!
    const block=parent.closest(blockSelector)
    if(block!==active || !(node instanceof Text)) {
      if(text.trim()) yield passage(text,parts)
      active=block
      text=''
      parts=[]
    }
    if(!(node instanceof Text) || !parent.checkVisibility() || parent.matches('details:not([open])')) continue
    const from=selection?.startContainer===node?selection.startOffset:0
    const to=selection?.endContainer===node?selection.endOffset:node.length
    if(to<=from) continue
    parts.push({node,at:text.length-from})
    text+=node.data.slice(from,to)
  }
  if(text.trim()) yield passage(text,parts)
}

function indexText(article:HTMLElement) {
  const parts:Part[]=[]
  const offsets=new Map<Node,number>()
  const boundaries:number[]=[],sections:number[]=[]
  let active:Element|null=null, text=''
  // Inherit the closest text block during one walk. Skipping entire control
  // subtrees avoids two ancestor selector searches per text node.
  function visit(parent:Element,block:Element) {
    for(let child=parent.firstChild;child;child=child.nextSibling) {
      if(child.nodeType===Node.TEXT_NODE) {
        const value=child.nodeValue
        if(!value) continue
        if(block!==active) {
          if(/^H[1-6]$/.test(block.tagName)) sections.push(boundaries.length)
          boundaries.push(text.length)
          active=block
        }
        parts.push({node:child as Text,at:text.length,block:boundaries.length})
        offsets.set(child,text.length)
        text+=value
      } else if(child.nodeType===Node.ELEMENT_NODE) {
        const el=child as Element
        if(el.localName==='button' || el.className &&
          (el.classList.contains('code-head') || el.classList.contains('katex-mathml'))) continue
        visit(el,groups.has(el.localName)?el:block)
      }
    }
  }
  visit(article,article)
  function partAt(at:number) {
    let lo=0,hi=parts.length
    while(lo+1<hi) {
      const mid=(lo+hi)>>>1
      if(parts[mid].at<=at) lo=mid
      else hi=mid
    }
    return parts[lo]
  }
  function range(start:number,end:number,a=partAt(start),b=partAt(end-1)) {
    const r=new Range()
    r.setStart(a.node,start-a.at)
    r.setEnd(b.node,end-b.at)
    return r
  }
  let stamp:number|undefined
  const version=()=>stamp??=fingerprint(text,0,text.length)
  function capture(r:Range,limit=Infinity) {
    const first=offsets.get(r.startContainer),last=offsets.get(r.endContainer)
    // A mouse selection usually has two Text endpoints. A bookmark or Select All
    // can end on an element, including non-readable children at either edge.
    const start=first!==undefined ? first+r.startOffset :
      parts.find(p=>r.intersectsNode(p.node))?.at
    const tail=last===undefined ? parts.findLast(p=>r.intersectsNode(p.node)) : undefined
    const end=last!==undefined ? last+r.endOffset : tail && tail.at+tail.node.length
    if(start===undefined || end===undefined || end<=start) return
    const quote=text.slice(start,Math.min(end,start+limit))
    return {start,quote,context:text.slice(Math.max(0,start-32),start),
      following:text.slice(start+quote.length,start+quote.length+32),version:version(),
      repeated:text.indexOf(quote)!==start || text.indexOf(quote,start+1)!==-1}
  }
  function headingOnly(at:number,sample:string) {
    // A sample may span several headings, whitespace and a full stop from
    // the previous paragraph. Look for actual body text in each block.
    const end=at+sample.length
    while(at<end) {
      const {node,block}=partAt(at)
      const next=Math.min(end,boundaries[block]??end)
      if(/[\p{L}\p{N}]/u.test(text.slice(at,next)) && !node.parentElement?.closest('h1,h2,h3,h4,h5,h6')) return false
      at=next
    }
    return true
  }
  function find(mark:QuoteAnchor) {
    const at=locateQuote(text,mark,version(),headingOnly)
    if(at!==undefined) return range(at,at+mark.quote.length)
  }
  function startOf(r:Range) {
    return (offsets.get(r.startContainer)??0)+r.startOffset
  }
  function matches(expr:RegExp,limit:number) {
    const ranges:Range[]=[]
    let hit:RegExpExecArray|null
    while(ranges.length<limit && (hit=expr.exec(text))) {
      const start=hit.index,end=expr.lastIndex
      const a=partAt(start),b=partAt(end-1)
      // Allow inline markup in a match, but never join two paragraphs or cells.
      if(a.block!==b.block) expr.lastIndex=boundaries[a.block]
      else ranges.push(range(start,end,a,b))
    }
    return ranges
  }
  function paragraph(node:Node,offset:number) {
    const at=offsets.get(node)
    if(at===undefined) return
    const block=partAt(at).block-1
    return point(block,at+offset-boundaries[block])
  }
  function point(block:number,offset=0) {
    const start=boundaries[block],end=boundaries[block+1]??text.length
    if(!text.slice(start,end).trim()) return
    return {block,offset:Math.min(end-start-1,offset),length:end-start,
      hash:fingerprint(text,start,end),before:fingerprint(text,start-80,start),after:fingerprint(text,end,end+80)}
  }
  // Save two neighbouring passages and a section as fallbacks. None of
  // these anchors contains source text or heading titles.
  function nearby(block:number) {
    const result:Paragraph[]=[]
    const start=sections.findLast(n=>n<=block)??-1
    const end=sections.find(n=>n>block)??boundaries.length
    for(const direction of [1,-1]) {
      for(let i=block+direction;i>start && i<end;i+=direction) {
        const p=point(i)
        if(p) {result.push(p);break}
      }
    }
    if(start>=0 && start!==block) {
      const p=point(start)
      if(p) result.push(p)
    }
    return result
  }
  function locate(p:Paragraph) {
    if(!Number.isSafeInteger(p.block) || !Number.isSafeInteger(p.offset) || p.offset<0 || p.offset>=p.length) return
    let closest=-1,best=Infinity,tied=false
    // If text was inserted above a repeated passage, prefer matching neighbours
    // over a closer paragraph with the same text but different surroundings.
    const check=(i:number)=>{
      const start=boundaries[i],end=boundaries[i+1]??text.length
      if(end-start!==p.length || fingerprint(text,start,end)!==p.hash) return
      const misses=Number(fingerprint(text,start-80,start)!==p.before)+Number(fingerprint(text,end,end+80)!==p.after)
      if(misses<best) {closest=start+p.offset;best=misses;tied=false}
      else if(misses===best) tied=true
    }
    check(p.block)
    if(best!==0) for(let i=0;i<boundaries.length;i++) if(i!==p.block) check(i)
    if(closest>=0 && !tied) return range(closest,closest+1)
  }
  return {capture,find,startOf,matches,paragraph,locate,nearby}
}

export type TextIndex=ReturnType<typeof indexText>

export function textSource(article:HTMLElement) {
  let current:TextIndex|undefined
  let observer:MutationObserver|undefined
  const invalidate=(records:MutationRecord[])=>{
    if(current && records.some(r=>!(r.target as Element).closest?.('button,.code-head'))) current=undefined
  }
  return ()=>{
    // A revision may contribute nodes to an existing page without ever
    // needing an index of its own. Observe only once there is text to cache.
    if(!observer) {
      observer=new MutationObserver(invalidate)
      observer.observe(article,{childList:true,subtree:true,characterData:true})
    }
    // Synchronous draw/line numbering can be followed by a query in this very task.
    else invalidate(observer.takeRecords())
    return current??=indexText(article)
  }
}
