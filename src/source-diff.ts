import {orderedMatches,type Change} from './block-diff'
import {changeDetails,excerpt} from './excerpt-diff'

export type SourceDiff={before:string[],after:string[],changes:Change[],grouped:boolean}
const limit=100000

// Compare actual source lines, including indentation, URLs, code and the
// final newline. There are no fingerprints or entries in the review history.
export function compareSources(original:string,revision:string):SourceDiff {
  const a=original.replace(/\r\n?/g,'\n'),b=revision.replace(/\r\n?/g,'\n')
  const changes:Change[]=[]
  if(a===b) return {before:[],after:[],changes,grouped:false}
  const lines=(text:string)=>text?text.split('\n',limit+1):[]
  const before=lines(a),after=lines(b)
  if(before.length>limit || after.length>limit) throw new Error('单份文档超过 10 万行，请分段对比。')
  let lo=0,left=before.length,right=after.length
  while(lo<left && lo<right && before[lo]===after[lo]) lo++
  while(left>lo && right>lo && before[left-1]===after[right-1]) {left--;right--}
  // Blank lines and repeated rows can produce quadratically many pairs.
  // In that case anchor on distinct lines, then trim each gap on both ends.
  const exact=orderedMatches(before,after,lo,left,right)
  const anchors=exact??orderedMatches(before,after,lo,left,right,true)??[]
  let oldStart=lo,start=lo
  function gap(oldEnd:number,end:number) {
    while(oldStart<oldEnd && start<end && before[oldStart]===after[start]) {oldStart++;start++}
    while(oldStart<oldEnd && start<end && before[oldEnd-1]===after[end-1]) {oldEnd--;end--}
    if(oldStart<oldEnd || start<end) changes.push({oldStart,oldEnd,start,end})
  }
  for(const {old,next} of anchors) {
    gap(old,next)
    oldStart=old+1
    start=next+1
  }
  gap(left,right)
  return {before,after,changes,grouped:!exact}
}

export function lineDetails(before:string,after:string) {
  if(!before || !after || before.length>210 || after.length>210) return
  return changeDetails({oldStart:0,oldEnd:1,start:0,end:1},
    [excerpt('source',[before])],[excerpt('source',[after])]).runs
}

export const rowsPerPage=50
type Row={before?:number,after?:number,context?:true}
export function sourceRows(diff:SourceDiff,c:Change,page:number) {
  const rows:Row[]=[]
  const oldCount=c.oldEnd-c.oldStart,newCount=c.end-c.start
  const length=Math.max(oldCount,newCount)
  const from=page*rowsPerPage,to=Math.min(length,from+rowsPerPage)
  // Only include common lines. Filtering out a neighbouring change must
  // never let it leak back into the context as an unchanged line.
  const at=diff.changes.indexOf(c)
  const above=c.oldStart-(diff.changes[at-1]?.oldEnd??0)
  const below=(diff.changes[at+1]?.oldStart??diff.before.length)-c.oldEnd
  if(!from) for(let i=Math.min(3,above);i>0;i--)
    rows.push({before:c.oldStart-i,after:c.start-i,context:true})
  for(let i=from;i<to;i++) rows.push({
    before:i<oldCount?c.oldStart+i:undefined,after:i<newCount?c.start+i:undefined
  })
  if(to===length) for(let i=0;i<Math.min(3,below);i++)
    rows.push({before:c.oldEnd+i,after:c.end+i,context:true})
  return {rows,pages:Math.ceil(length/rowsPerPage)}
}
