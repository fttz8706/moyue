// Offsets are UTF-16 code units, as in DOM Range and the saved 2.0 annotations.
// Find and annotations must both skip the reader's controls and the hidden MathML.
type Part = {node:Text,at:number,block:number}
type Anchor = {start:number,quote:string,context:string}
// Store line positions without copying passages into the reading history.
export type Paragraph = {block:number,offset:number,length:number,hash:number,before:number,after:number}
function fingerprint(text:string,from:number,to:number) {
  let hash=2166136261
  for(let i=Math.max(0,from),end=Math.min(to,text.length);i<end;i++)
    hash=Math.imul(hash^text.charCodeAt(i),16777619)
  return hash>>>0
}
const groups=new Set('h1 h2 h3 h4 h5 h6 p pre td th li summary div blockquote article'.split(' '))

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
  function capture(r:Range) {
    const first=offsets.get(r.startContainer),last=offsets.get(r.endContainer)
    // A mouse selection usually has two Text endpoints. A bookmark or Select All
    // can end on an element, including non-readable children at either edge.
    const start=first!==undefined ? first+r.startOffset :
      parts.find(p=>r.intersectsNode(p.node))?.at
    const tail=last===undefined ? parts.findLast(p=>r.intersectsNode(p.node)) : undefined
    const end=last!==undefined ? last+r.endOffset : tail && tail.at+tail.node.length
    if(start===undefined || end===undefined || end<=start) return
    return {start,quote:text.slice(start,end),context:text.slice(Math.max(0,start-32),start)}
  }
  function find({quote,start,context}:Anchor) {
    if(!quote) return
    const matchesContext=(i:number)=>!context || text.endsWith(context,i)
    // Unmodified documents need no substring scan, even for common short quotes.
    if(start>=0 && text.startsWith(quote,start) && matchesContext(start))
      return range(start,start+quote.length)
    let at=-1,best=Infinity
    for(let i=text.indexOf(quote);i!==-1;i=text.indexOf(quote,i+1)) {
      const cost=Math.abs(i-start)+(matchesContext(i)?0:text.length+1)
      if(cost<best) {at=i;best=cost}
      if(i>start && i-start>=best) break
    }
    if(at>=0) return range(at,at+quote.length)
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
  return {capture,find,matches,paragraph,locate,nearby}
}

export type TextIndex=ReturnType<typeof indexText>

export function textSource(article:HTMLElement) {
  let current:TextIndex|undefined
  const invalidate=(records:MutationRecord[])=>{
    if(current && records.some(r=>!(r.target as Element).closest?.('button,.code-head'))) current=undefined
  }
  const observer=new MutationObserver(invalidate)
  observer.observe(article,{childList:true,subtree:true,characterData:true})
  return ()=>{
    // Synchronous draw/line numbering can be followed by a query in this very task.
    invalidate(observer.takeRecords())
    return current??=indexText(article)
  }
}
