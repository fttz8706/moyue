// Offsets belong to one version. A nearby copy of the same sentence is not
// necessarily the sentence that the reader annotated.
export type QuoteAnchor={
  quote:string,start:number,context:string,following?:string,version?:number,repeated?:boolean,section?:string
}
const weight=(match:string,full:string)=>!match?0:match===full?2:1

export function locateQuote(text:string,mark:QuoteAnchor,version:number,headingOnly?:(at:number,sample:string)=>boolean) {
  const {quote,start,context,following,section}=mark
  if(!quote) return
  const left=context||'',right=following||''
  if(mark.version===version && start>=0 && text.startsWith(quote,start) &&
      text.endsWith(left,start) && text.startsWith(right,start+quote.length)) return start
  const first=text.indexOf(quote)
  if(first<0) return
  // A common heading can fill the whole context window, including the
  // ten-character fallback. It cannot corroborate a quote by itself.
  const meaningful=(s:string)=>/[\p{L}\p{N}]/u.test(s)
  const before=meaningful(left)?left:'',after=meaningful(right)?right:''
  const tail=before.slice(-10),head=after.slice(0,10)
  const partialLeft=left.length>10 && meaningful(tail)
  const partialRight=right.length>10 && meaningful(head)
  if(!before && !after) return
  function unchangedBody(at:number,sample:string) {
    return at>=0 && text.startsWith(sample,at) && meaningful(sample) && headingOnly?.(at,sample)===false
  }
  let best=0,at=-1,tied=false,visits=0
  for(let i=first;i>=0;i=text.indexOf(quote,i+1)) {
    if(++visits>5000) return
    // The opposite side may have been edited. Never use distance alone
    // to resolve a tie, especially after a paragraph has been deleted.
    const end=i+quote.length
    const l=before && text.endsWith(before,i)?before:partialLeft && text.endsWith(tail,i)?tail:''
    const r=after && text.startsWith(after,end)?after:partialRight && text.startsWith(head,end)?head:''
    if(!l && !r) continue
    // A surviving copy may share one side with a deleted repeat.
    if(mark.repeated && before && after && (!l || !r)) continue
    // In the reader, check the actual blocks on both sides, including
    // headings longer than the stored section label and the next heading.
    const leftText=l && !(headingOnly?.(i-l.length,l) ?? section?.endsWith(l.trim()))
    const rightText=r && !headingOnly?.(end,r)
    if(!leftText && !rightText) {
      // An edit in the adjacent sentence may leave the other end of the
      // saved window intact. Require a complete match on one side, plus
      // a disjoint, exact body sample on the other. Never resolve repeats
      // or search beyond the saved context with this fallback.
      if(mark.repeated || i!==first || text.indexOf(quote,i+1)>=0) continue
      const earlier=r && r===after && before.length>=20 && unchangedBody(i-before.length,before.slice(0,10))
      const later=l && l===before && after.length>=20 && unchangedBody(end+after.length-10,after.slice(-10))
      if(!earlier && !later) continue
    }
    const score=weight(l,before)+weight(r,after)
    if(score>best) {best=score;at=i;tied=false}
    else if(score===best) tied=true
  }
  if(at>=0 && !tied) return at
}
