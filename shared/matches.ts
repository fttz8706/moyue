export type MatchOptions={matchCase?:boolean,wholeWord?:boolean}
export type Match={from:number,to:number}

export function fold(text:string,matchCase=false) {
  const value=text.normalize('NFC')
  return matchCase?value:value.toLowerCase()
}

// A word may contain underscores, apostrophes and hyphens, but surrounding
// quotation marks don't change its boundaries. Inspect up to two code points.
const neighbor=/^[\p{L}\p{M}\p{N}_]/u
const before=/[\p{L}\p{M}\p{N}_]['’\u2010\u2011\x2d]?$/u
const after=/^['’\u2010\u2011\x2d]?[\p{L}\p{M}\p{N}_]/u
const trailing=/[\p{L}\p{M}\p{N}_]$/u
export function wholeAt(text:string,start:number,end:number,low=0,high=text.length) {
  if(start>low && neighbor.test(text.slice(start,start+2)) && before.test(text.slice(Math.max(low,start-4),start))) return false
  return !(end<high && trailing.test(text.slice(Math.max(start,end-2),end)) && after.test(text.slice(end,Math.min(high,end+4))))
}

const segments=new Intl.Segmenter(undefined,{granularity:'grapheme'})
// NFC can combine several code units and case folding can expand others.
// Only segment runs that can change, with one preceding base character for
// combining accents. Offsets elsewhere differ by a constant. A single accent
// near the end of a book must not force a grapheme walk over the whole book.
function* changes(text:string,matchCase:boolean) {
  let shift=0
  for(const match of text.matchAll(/[^\x00-\x7f\u3400-\u9fff]+/g)) {
    const start=Math.max(0,match.index-1)
    const run=text.slice(start,match.index+match[0].length)
    if((matchCase || !run.includes('\u0130')) && run.normalize('NFC')===run) continue
    for(const {segment,index} of segments.segment(run)) {
      const size=fold(segment,matchCase).length
      if(size===segment.length) continue
      const from=start+index-shift
      shift+=segment.length-size
      yield {from,to:from+size,shift}
    }
  }
}
function originalOffsets(text:string,matchCase:boolean) {
  const spans=changes(text,matchCase)
  let shift=0,next=spans.next().value
  return (at:number)=>{
    while(next && at>=next.to) {
      shift=next.shift
      next=spans.next().value
    }
    return next && at>next.from?-1:at+shift
  }
}

export function* literalMatches(text:string,term:string,options:MatchOptions={},normalized?:string):Generator<Match> {
  const {matchCase=false,wholeWord=false}=options
  const key=fold(term,matchCase)
  if(!key) return
  const input=normalized??fold(text,matchCase)
  let i=input.indexOf(key)
  if(i<0) return
  const aligned=text===input || text.length===input.length &&
    (matchCase || !text.includes('\u0130')) && text.normalize('NFC')===text
  const offset=aligned?undefined:originalOffsets(text,matchCase)
  while(i!==-1) {
    const from=offset?offset(i):i
    const to=offset?offset(i+key.length):i+key.length
    const accepted=from>=0 && to>from && (!wholeWord || wholeAt(text,from,to))
    if(accepted) yield {from,to}
    i=input.indexOf(key,i+(accepted || offset?key.length:1))
  }
}
