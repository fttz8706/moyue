import type {Change} from './block-diff'

// These short samples belong to the open session only. Keep cell boundaries
// separate from the visible separator, which can be part of a cell's text.
export type Excerpt={kind:string,text:string,clipped?:true,cells?:string[]}
const separator=' ｜ '
export function excerpt(kind:string,parts:string[]):Excerpt {
  const text=parts.length===1?parts[0]:parts.join(separator)
  if(text.length>210) return {kind,text:text.slice(0,210).replace(/[\uD800-\uDBFF]$/,'')+'…',clipped:true}
  return kind==='TR'?{kind,text,cells:parts}:{kind,text}
}

type Run={before:string,after:string}
type Details={before:string,after:string,reason?:string,runs?:Run[]}
const meaningful=(value:string)=>/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(value)
const digit=/^\p{Nd}$/u
let graphemes:Intl.Segmenter|undefined
function units(text:string) {
  graphemes??=new Intl.Segmenter('zh',{granularity:'grapheme'})
  const pieces=Array.from(graphemes.segment(text),part=>part.segment)
  const tokens:string[]=[]
  for(let i=0;i<pieces.length;i++) {
    let part=pieces[i]
    // Never highlight only the last digit of a price, or part of an emoji.
    if(digit.test(part)) {
      while(i+1<pieces.length) {
        if(digit.test(pieces[i+1])) part+=pieces[++i]
        else if(/^[,.，．]$/.test(pieces[i+1]) && digit.test(pieces[i+2])) part+=pieces[++i]+pieces[++i]
        else break
      }
    } else if(/^[a-z]$/i.test(part)) {
      while(i+1<pieces.length && /^[a-z]$/i.test(pieces[i+1])) part+=pieces[++i]
    }
    tokens.push(part)
  }
  return tokens
}

// Bound the quadratic work to one short excerpt at a time, and only when
// the reader asks. Compare optimal alignments in both directions so repeated
// phrases with multiple possible positions don't acquire a guessed highlight.
function align(a:string[],b:string[]) {
  const width=b.length+1,grid=new Uint16Array((a.length+1)*width)
  for(let i=a.length-1;i>=0;i--) {
    for(let j=b.length-1;j>=0;j--) {
      const k=i*width+j
      grid[k]=a[i]===b[j]?1+grid[k+width+1]:Math.max(grid[k+width],grid[k+1])
    }
  }
  const pairs:[number,number][]=[]
  for(let i=0,j=0;i<a.length && j<b.length;) {
    if(a[i]===b[j]) pairs.push([i++,j++])
    else if(grid[(i+1)*width+j]>=grid[i*width+j+1]) i++
    else j++
  }
  return pairs
}

function compareText(before:string,after:string,cell:boolean):Run[]|undefined {
  if(before===after) return [{before,after}]
  const a=units(before),b=units(after)
  const pairs=align(a,b)
  const common=pairs.filter(([i])=>meaningful(a[i]))
  if(!common.length || common.length*4<Math.min(a.length,b.length)) {
    // A matching row label and column position can identify a replaced
    // cell even when the entire amount has changed.
    if(cell || a.length===1 && b.length===1 && /^\p{Nd}/u.test(before) && /^\p{Nd}/u.test(after))
      return [{before,after}]
    return
  }
  const reverse=align(a.toReversed(),b.toReversed()).reverse()
    .map(([i,j])=>[a.length-1-i,b.length-1-j]).filter(([i])=>meaningful(a[i]))
  if(common.length!==reverse.length || common.some(([i,j],n)=>i!==reverse[n][0] || j!==reverse[n][1])) return
  const runs:Run[]=[]
  let left=0,right=0
  for(const [i,j] of [...pairs,[a.length,b.length]]) {
    if(i>left || j>right) runs.push({before:a.slice(left,i).join(''),after:b.slice(right,j).join('')})
    if(i<a.length) {
      const last=runs.at(-1)
      if(last && last.before===last.after) {
        last.before+=a[i]
        last.after+=b[j]
      }
      else runs.push({before:a[i],after:b[j]})
    }
    left=i+1
    right=j+1
  }
  return runs
}

function pair(old:Excerpt,now:Excerpt) {
  if(old.kind!==now.kind || old.text===now.text) return
  const a=old.cells,b=now.cells
  if(!a && !b) return compareText(old.text,now.text,false)
  if(!a || !b || a.length!==b.length) return
  const stable=a.some((value,i)=>value===b[i] && meaningful(value))
  const runs:Run[]=[]
  for(let i=0;i<a.length;i++) {
    const part=compareText(a[i],b[i],stable)
    if(!part) return
    if(i) runs.push({before:separator,after:separator})
    runs.push(...part)
  }
  return runs
}

// Two adjacent rows can trade places inside a single update. A common unit
// such as “元” is insufficient to identify either row in that case.
function identifiableRow(old:Excerpt[],now:Excerpt[],i:number) {
  return old[i].cells?.some((value,col)=>meaningful(value) && now[i].cells?.[col]===value &&
    old.every((row,j)=>j===i || row.cells?.[col]!==value) &&
    now.every((row,j)=>j===i || row.cells?.[col]!==value))
}

export function changeDetails(c:Change,previous:Excerpt[]|undefined,current:Excerpt[]|undefined):Details {
  const old=previous?.slice(c.oldStart,Math.min(c.oldEnd,c.oldStart+3))??[]
  const now=current?.slice(c.start,Math.min(c.end,c.start+3))??[]
  const before=old.map(x=>x.text).join('\n\n'),after=now.map(x=>x.text).join('\n\n')
  const unavailable=(reason:string)=>({before,after,reason})
  if(!before.trim()) return unavailable('未保留旧文')
  if(old.length<c.oldEnd-c.oldStart || now.length<c.end-c.start || [...old,...now].some(x=>x.clipped))
    return unavailable('摘录不完整，仅显示保留的片段')
  if(!now.length) return {before,after}
  if(before===after) return unavailable('可见文字相同，请核对正文中的格式、链接或状态')
  const uncertain='无法可靠对齐，仅显示前后摘录'
  if(old.length!==now.length) return unavailable(uncertain)
  const runs:Run[]=[]
  for(let i=0;i<old.length;i++) {
    if(old.length>1 && old[i].cells && !identifiableRow(old,now,i)) return unavailable(uncertain)
    const items=pair(old[i],now[i])
    if(!items) return unavailable(uncertain)
    if(i) runs.push({before:'\n\n',after:'\n\n'})
    runs.push(...items)
  }
  if(runs.filter(r=>r.before!==r.after).length>8) return unavailable(uncertain)
  return {before,after,runs}
}
