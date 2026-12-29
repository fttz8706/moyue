// Offsets belong to one version. A nearby copy of the same sentence is not
// necessarily the sentence that the reader annotated.
export type QuoteAnchor={
  quote:string,start:number,context:string,following?:string,version?:number,repeated?:boolean
}

export function locateQuote(text:string,mark:QuoteAnchor,version:number,sameSection?:(at:number)=>boolean) {
  const {quote,start,context,following}=mark
  if(!quote) return
  const left=context||'',right=following||''
  if(mark.version===version && start>=0 && text.startsWith(quote,start) &&
      text.endsWith(left,start) && text.startsWith(right,start+quote.length)) return start
  const first=text.indexOf(quote)
  if(first<0) return
  const multiple=text.indexOf(quote,first+1)>=0
  // A replacement document may contain one identical sentence. For an
  // otherwise unrelated passage, keep the annotation for manual review.
  if(!multiple && !mark.repeated && quote.trim().length>=6 && sameSection?.(first)) return first
  let best=0,at=-1,tied=false,visits=0
  for(let i=first;i>=0;i=text.indexOf(quote,i+1)) {
    if(++visits>5000) return
    // The opposite side may have been edited. Never use distance alone
    // to resolve a tie, especially after a paragraph has been deleted.
    let score=0
    if(left.trim()) {
      if(text.endsWith(left,i)) score+=2
      else if(left.slice(-10).trim() && text.endsWith(left.slice(-10),i)) score++
    }
    if(right.trim()) {
      if(text.startsWith(right,i+quote.length)) score+=2
      else if(right.slice(0,10).trim() && text.startsWith(right.slice(0,10),i+quote.length)) score++
    }
    if(score>best) {best=score;at=i;tied=false}
    else if(score===best) tied=true
  }
  if(at>=0 && !tied) return at
  // The oldest annotation format only recorded the left context.
  if(!multiple && !mark.repeated && !left.trim() && !right.trim() && start===first) return first
}
