// Negative keys start a section. Comparisons need only ordered, fixed-size
// fingerprints. Old text and DOM nodes never enter the alignment algorithm.
export type Signature={keys:number[],coarse?:boolean}
export type Change={start:number,end:number,oldStart:number,oldEnd:number}
export const blockLimit=16000
export const typeOfChange=(c:Change)=>c.start===c.end?'删除':c.oldStart===c.oldEnd?'新增':'修改'

// The old interval belongs to an immutable comparison point. Later edits
// elsewhere can shift both the change number and the current block offsets.
// Insertions share an empty interval, so also identify what was inserted.
export type ReviewPoint={from:number,to:number} & (
  {kind:'edit'|'delete'} | {kind:'insert',key:number}
)
export function reviewPoint(c:Change,current:Signature):ReviewPoint {
  const {oldStart:from,oldEnd:to,start,end}=c
  if(from===to) return {from,to,kind:'insert',key:blockKey(current.keys.slice(start,end).join(','))}
  return {from,to,kind:start===end?'delete':'edit'}
}

export function findReviewPoint(point:ReviewPoint,changes:Change[],current:Signature) {
  let found=-1
  for(const [index,c] of changes.entries()) {
    if(c.oldStart!==point.from || c.oldEnd!==point.to) continue
    const target=reviewPoint(c,current)
    if(target.kind!==point.kind) continue
    if(target.kind==='insert' && (point.kind!=='insert' || target.key!==point.key)) continue
    // Multiple identical inserted sections can share one empty interval.
    if(found>=0) return -1
    found=index
  }
  return found
}

export function blockKey(value:string,heading=false) {
  let a=2166136261,b=5381
  for(let i=0;i<value.length;i++) {
    const c=value.charCodeAt(i)
    a=Math.imul(a^c,16777619)
    b=Math.imul(b,33)^c
  }
  const id=(a>>>0)*1048576+(b&0xfffff)+1
  return heading?-id:id
}

type Match={old:number,next:number,prev?:Match}
// Hunt–Szymanski: visit only equal pairs and keep the leftmost end for each
// chain length. Cap the candidate set before allocating links for repetitions.
export function orderedMatches<T>(a:T[],b:T[],lo:number,left:number,right:number,uniqueOnly=false) {
  const positions=new Map<T,number[]>()
  for(let i=lo;i<left;i++) {
    const list=positions.get(a[i])
    if(list) list.push(i)
    else positions.set(a[i],[i])
  }
  const tails:Match[]=[]
  let budget=160000
  for(let j=lo;j<right;j++) {
    const list=positions.get(b[j])
    if(!list || uniqueOnly && list.length!==1) continue
    budget-=list.length
    if(budget<0) return null
    for(let k=list.length-1;k>=0;k--) {
      const i=list[k]
      let low=0,high=tails.length
      while(low<high) {
        const mid=(low+high)>>>1
        if(tails[mid].old<i) low=mid+1
        else high=mid
      }
      if(tails[low]?.old===i) continue
      tails[low]={old:i,next:j,prev:tails[low-1]}
    }
  }
  const matches:Match[]=[]
  for(let match=tails.at(-1);match;match=match.prev) matches.push(match)
  return matches.reverse()
}

// Split a run at chapter boundaries on either side. The first piece belongs
// to the preceding section, even if it is empty on one side of the change.
function sections(keys:number[],from:number,to:number) {
  const breaks=[]
  for(let i=from;i<to;i++) if(keys[i]<0) breaks.push(i)
  breaks.push(to)
  return breaks
}

// A null result means the document changed but precise navigation would be
// misleading. An empty result means the two rendered versions are identical.
export function differences(before:Signature,after:Signature):Change[]|null {
  const a=before.keys,b=after.keys
  let lo=0,left=a.length,right=b.length
  if(!!before.coarse!==!!after.coarse) return null
  while(lo<left && lo<right && a[lo]===b[lo]) lo++
  if(lo===left && lo===right) return []
  if(before.coarse || after.coarse) return null
  while(left>lo && right>lo && a[left-1]===b[right-1]) {left--;right--}
  const anchors=orderedMatches(a,b,lo,left,right)
  if(!anchors) return null
  const common=lo+anchors.length+a.length-left
  const shorter=Math.min(a.length,b.length)
  if(shorter>=6 && common*5<shorter) return null

  const changes:Change[]=[]
  let oldStart=lo,start=lo
  anchors.push({old:left,next:right})
  for(const {old,next} of anchors) {
    if(old>oldStart || next>start) {
      const previous=sections(a,oldStart,old),current=sections(b,start,next)
      for(let i=0;i<Math.max(previous.length,current.length);i++) {
        const oldEnd=previous[i]??old,end=current[i]??next
        if(oldEnd!==oldStart || end!==start) changes.push({start,end,oldStart,oldEnd})
        if(changes.length>200) return null
        oldStart=oldEnd
        start=end
      }
    }
    oldStart=old+1
    start=next+1
  }
  return changes
}
