import assert from 'node:assert/strict'
import {test} from 'node:test'
import {changeHistory} from '../src/change-history'
import {changeDetails,excerpt} from '../src/excerpt-diff'
import {blockKey,differences,findReviewPoint,reviewPoint,typeOfChange} from '../src/block-diff'

const compare=(old:number[],next:number[])=>differences({keys:old},{keys:next})
test('a baseline survives repeated budget edits, a reverted addition, confirmation and undo',()=>{
  const a=[-1,2,-3,4,5,-6,7,8,-9,10]
  const b=[-1,11,2,-3,12,5,-6,7,8,-9,10]
  const c=[-1,11,2,-3,13,5,-6,7,8,-9]
  const d=[-1,2,-3,13,5,-6,7,8,-9]
  const e=[-1,2,-3,14,5,-6,7,8,-9]
  assert.deepEqual([a,b,c,d].map(next=>compare(a,next)?.length),[0,2,3,2])
  assert.deepEqual(compare(a,c)?.map(typeOfChange),['新增','修改','删除'])
  assert.deepEqual(compare(a,c)?.at(-1),{oldStart:9,oldEnd:10,start:10,end:10})
  assert.deepEqual(compare(d,d),[])
  assert.equal(compare(d,e)?.length,1)
  assert.equal(compare(a,e)?.length,2)
})
test('contiguous changes merge only inside one section, including deleted headings',()=>{
  assert.deepEqual(compare([-1,1,2,-3,3],[-1,10,20,-4,30]),[
    {oldStart:1,oldEnd:3,start:1,end:3},
    {oldStart:3,oldEnd:5,start:3,end:5}
  ])
  assert.equal(compare([-1,1,2,-3,3,-4,4],[-1,1])?.length,3)
  assert.equal(compare([],[-1,2,-3,4])?.length,2)
  assert.deepEqual(compare([],[]),[])
  assert.deepEqual(compare([1],[]),[{oldStart:0,oldEnd:1,start:0,end:0}])
  assert.ok(blockKey('春日市集',true)<0)
  assert.notEqual(blockKey('<input checked>'),blockKey('<input>'))
  assert.notEqual(blockKey('<a href="1">说明</a>'),blockKey('<a href="2">说明</a>'))
})
test('bounded fallback for rewrites, degenerate repeated input and coarse summaries',()=>{
  assert.equal(compare([-1,1,2,3,4,5],[-1,11,12,13,14,15]),null)
  const repeated=Array<number>(10000).fill(2)
  assert.equal(compare([3,...repeated,4],[4,...repeated,3]),null)
  assert.deepEqual(compare(repeated,[1,...repeated]),[{oldStart:0,oldEnd:0,start:0,end:1}])
  assert.deepEqual(differences({keys:[11],coarse:true},{keys:[11],coarse:true}),[])
  assert.equal(differences({keys:[11],coarse:true},{keys:[12],coarse:true}),null)
})
test('each edit script reconstructs its target, with duplicates and empty sections',()=>{
  let state=212
  function random(n:number) {
    state=(Math.imul(state,1664525)+1013904223)>>>0
    return state%n
  }
  const sample=()=>Array.from({length:random(41)},()=>random(8)-2)
  for(let trial=0;trial<2000;trial++) {
    const a=sample(),b=sample()
    const script=compare(a,b)
    if(!script) continue
    const result:number[]=[]
    let from=0,last=0
    for(const {oldStart,oldEnd,start,end} of script) {
      assert.ok(oldStart>=from && start>=last)
      assert.deepEqual(a.slice(from,oldStart),b.slice(last,start))
      assert.ok(!b.slice(start+1,end).some(n=>n<0))
      assert.ok(!a.slice(oldStart+1,oldEnd).some(n=>n<0))
      result.push(...a.slice(from,oldStart),...b.slice(start,end))
      from=oldEnd
      last=end
    }
    result.push(...a.slice(from))
    assert.deepEqual(result,b)
  }
})

test('only an explicit confirmation, or an uncontested self-edit, advances the comparison point',()=>{
  const h=changeHistory(),path='/目录/方案.md'
  const a={keys:[-1,2,3,4]},b={keys:[-1,5,3,4]},c={keys:[-1,5,3,6]}
  assert.equal(h.compare(path,a).baseline.count,0)
  assert.equal(h.compare(path,b).baseline.count,1)
  assert.equal(h.compare(path,c,'clean').baseline.count,2)
  assert.equal(h.compare(path,c).baseline.own,true)
  const undo=h.confirm(path,c)
  assert.equal(h.count(path),0)
  assert.equal(h.compare(path,b).baseline.count,1)
  undo()
  assert.equal(h.compare(path,c).baseline.count,2)
  h.confirm(path,c)
  assert.equal(h.compare(path,a,'clean').baseline.count,0)
  assert.equal(h.compare(path,b,'mixed').baseline.own,true)
  h.remove('/目录','/改名')
  assert.equal(h.count(path),0)
  assert.equal(h.count('/改名/方案.md'),1)
  h.remove()
  assert.equal(h.compare('/改名/方案.md',c).baseline.count,0)
})

test('stored baselines exclude old text, limit the history and reject malformed keys',()=>{
  const h=changeHistory(),paths=Array.from({length:24},(_,i)=>'/草稿/'+i+'.md')
  for(const path of paths) h.compare(path,{keys:[-13,4,88],excerpts:['保密的旧标题','备选场地','预算'].map(text=>({kind:'P',text}))})
  const saved=h.saved(paths.slice().reverse())!
  assert.doesNotMatch(saved,/保密|场地|预算|excerpt/)
  assert.equal(JSON.parse(saved).files.length,20)
  const path=paths.at(-1)!
  h.load(saved,[path])
  assert.deepEqual(h.compare(path,{keys:[-13,4,77]}).baseline.snapshot.keys,[-13,4,88])
  assert.equal(h.compare(paths[6],{keys:[1]}).baseline.count,0)
  const doc=JSON.parse(saved)
  doc.files[0].keys.push('不能保存旧文')
  h.load(JSON.stringify(doc),[path])
  assert.equal(h.saved([path]),null)
  h.load('unlikely to be JSON',[path])
  assert.equal(h.saved([path]),null)
  h.load(saved,[])
  assert.equal(h.saved(paths),null)
  for(const p of paths) h.compare(p,{keys:Array(16000).fill(2**52)})
  const limited=h.saved(paths.slice().reverse())!
  assert.ok(limited.length<1000000)
  assert.equal(JSON.parse(limited).files.length,3)
})

test('undo is scoped to the last confirmation even after another version arrives',()=>{
  const h=changeHistory(),path='/目录/多轮.md'
  const a={keys:[1,2,3]},b={keys:[8,2,3]},c={keys:[8,2,5]}
  h.compare(path,a)
  const first=h.confirm(path,b)
  h.compare(path,c)
  const second=h.confirm(path,c)
  first()
  assert.equal(h.compare(path,c).baseline.count,0)
  second()
  assert.equal(h.compare(path,c).baseline.count,1)
  h.remove(path)
  first()
  assert.equal(h.saved([path]),null)
})

test('resume follows the original interval when the ordinal changes, never an unrelated insertion',()=>{
  const old={keys:[-1,2,3,-4,5,6,-7,8,9]},a={keys:[-1,2,3,-4,10,6,-7,8,9]}
  const changed=differences(old,a)![0]
  const point=reviewPoint(changed,a)
  const find=(keys:number[])=>findReviewPoint(point,differences(old,{keys})!,{keys})
  assert.equal(find([-1,11,2,3,-4,12,6,-7,8,9]),1)
  assert.equal(find([-1,11,2,3,-4,5,6,-7,8,9]),-1)
  assert.equal(find([-1,11,2,3,-4,6,-7,8,9]),-1)
  assert.equal(find([-1,11,2,3,-4,12,13,-7,8,9]),-1)
  const items={keys:[-1,2,3,-4,5,10,6,-7,8,9]}
  const added=reviewPoint(differences(old,items)![0],items)
  for(const [key,index] of [[10,1],[11,-1]]) {
    const now={keys:[-1,11,2,3,-4,5,key,6,-7,8,9]}
    assert.equal(findReviewPoint(added,differences(old,now)!,now),index)
  }
  const repeated={keys:[-10,20,-10,20]}
  const sections=differences({keys:[]},repeated)!
  assert.equal(findReviewPoint(reviewPoint(sections[1],repeated),sections,repeated),-1)
})

test('only verified counts appear on home, and confirmation, undo, rename and reversion carry the right point',()=>{
  const h=changeHistory(),path='/目录/复核.md',renamed='/新目录/复核.md'
  const a={keys:[1,2,3]},b={keys:[8,2,5]}
  h.compare(path,a)
  const {baseline,changes}=h.compare(path,b)
  h.visit(baseline,changes![1],b)
  assert.equal(h.notice(path),'2 处更新')
  const saved=h.saved([path])
  h.load(saved,[path])
  assert.equal(h.notice(path),'上次未核对完')
  assert.equal(h.count(path),0)
  assert.equal(h.saved([path]),saved)
  h.remove('/目录','/新目录')
  assert.equal(h.notice(path),'')
  assert.equal(h.notice(renamed),'上次未核对完')
  assert.deepEqual(h.compare(renamed,b).baseline.point,baseline.point)
  assert.equal(h.notice(renamed),'2 处更新')
  h.stale(renamed)
  assert.equal(h.notice(renamed),'上次未核对完')
  h.stale(renamed,false)
  assert.equal(h.notice(renamed),'2 处更新')
  const undo=h.confirm(renamed,b)
  assert.equal(h.notice(renamed),'')
  assert.equal(JSON.parse(h.saved([renamed])!).files[0].point,undefined)
  undo()
  assert.deepEqual(h.compare(renamed,b).baseline.point,baseline.point)
  assert.equal(h.compare(renamed,a).baseline.point,undefined)
  assert.equal(h.notice(renamed),'')
  h.load(saved,[path])
  h.forgetRestored()
  assert.equal(h.notice(path),'')
  assert.equal(h.saved([path]),null)
})

test('old comparisons and malformed cursors still verify their keys without inventing pending work or saving text',()=>{
  const h=changeHistory(),path='/文档.md'
  const load=(version:number,point:unknown,pending:unknown=true)=>{
    const files=[{path,keys:[1,2,3],confirmed:false,own:false,pending,point}]
    h.load(JSON.stringify({version,files}),[path])
    return JSON.parse(h.saved([path])!).files[0]
  }
  const valid={kind:'insert',from:2,to:2,key:42}
  assert.equal(load(1,valid).point,undefined)
  assert.equal(h.notice(path),'')
  assert.equal(h.compare(path,{keys:[1,2,9]}).baseline.count,1)
  assert.equal(load(2,valid,'true').point,undefined)
  assert.equal(h.notice(path),'')
  assert.deepEqual(load(2,{...valid,text:'删除的旧文'}).point,valid)
  for(const point of [null,'旧文',{...valid,from:3},{...valid,key:NaN},{...valid,key:'摘录'},
    {...valid,to:9},{...valid,kind:'edit'},{kind:'delete',from:-1,to:1},{kind:'edit',from:0.5,to:1}]) {
    assert.equal(load(2,point).point,undefined)
    assert.equal(h.notice(path),'上次未核对完')
    assert.equal(h.compare(path,{keys:[1,2,9]}).baseline.count,1)
  }
})

test('word-level review preserves amounts, negations, emoji and the verbatim text on each side',()=>{
  const pair={start:0,end:1,oldStart:0,oldEnd:1}
  for(const [a,b,left,right] of [
    ['预算 8 万','预算 12 万','8','12'],
    ['本期金额为 12,340.50 元。','本期金额为 12,345.00 元。','12,340.50','12,345.00'],
    ['可以','不可以','','不'],
    ['不可以','可以','不',''],
    ['会议👩‍💻开始','会议👨‍💻开始','👩‍💻','👨‍💻'],
    ['只读 Read Only','只读 Edit Only','Read','Edit'],
    ['金额：１１万元。','金额：１２万元。','１１','１２']
  ]) {
    const {runs}=changeDetails(pair,[excerpt('P',[a])],[excerpt('P',[b])])
    assert.ok(runs,a)
    assert.equal(runs.map(r=>r.before).join(''),a)
    assert.equal(runs.map(r=>r.after).join(''),b)
    assert.deepEqual(runs.filter(r=>r.before!==r.after),[{before:left,after:right}])
  }
})
test('table cell boundaries survive comparison and merged rows still make one update',()=>{
  const pair={start:0,end:2,oldStart:0,oldEnd:2}
  const old=[excerpt('TR',['明细 ｜ 描述','8 万']),excerpt('TR',['交通','18'])]
  const now=[excerpt('TR',['明细 ｜ 描述','12 万']),excerpt('TR',['交通','19'])]
  const {runs}=changeDetails(pair,old,now)
  assert.ok(runs)
  assert.equal(runs.map(r=>r.before).join(''),'明细 ｜ 描述 ｜ 8 万\n\n交通 ｜ 18')
  assert.equal(runs.map(r=>r.after).join(''),'明细 ｜ 描述 ｜ 12 万\n\n交通 ｜ 19')
  assert.deepEqual(runs.filter(r=>r.before!==r.after),[{before:'8',after:'12'},{before:'18',after:'19'}])
  assert.ok(changeDetails(pair,old,[now[0],excerpt('TR',['交通','12','元'])]).reason)
  const row=(name:string,amount:string)=>excerpt('TR',[name,amount,'元'])
  const reordered=changeDetails(pair,[row('材料','8'),row('车费','18')],[row('车费','19'),row('材料','12')])
  assert.match(reordered.reason!,/无法可靠对齐/)
  assert.equal(reordered.runs,undefined)
})
test('missing, truncated, ambiguous and structure-only excerpts never invent a precise change',()=>{
  const pair={start:0,end:1,oldStart:0,oldEnd:1}
  const p=(s:string)=>excerpt('P',[s])
  assert.equal(changeDetails(pair,undefined,[p('新句子')]).reason,'未保留旧文')
  for(const [a,b] of [
    [p('旧'.repeat(220)),p('旧的文字')],
    [p('标题'),excerpt('H2',['新标题'])],
    [p('预算'),p('预算')],
    [p('同一句。同一句。'),p('同一句。')],
    [p('接力赛。'),p('大水坝。')],
    [p('见附件。'),p('见附件。'.repeat(75))]
  ]) {
    const detail=changeDetails(pair,[a],[b])
    assert.ok(detail.reason)
    assert.equal(detail.runs,undefined)
  }
  assert.ok(changeDetails({...pair,end:2},[p('旧版')],[p('新版'),p('又一段')]).reason)
  assert.ok(changeDetails({...pair,end:4,oldEnd:4},Array(4).fill(p('一')),Array(4).fill(p('二'))).reason)
  assert.deepEqual(changeDetails({...pair,end:0},[p('删掉这句')],[]),{before:'删掉这句',after:''})
  assert.equal(p('字'.repeat(209)+'🌷').text,'字'.repeat(209)+'…')
  assert.equal(p('句末本来有省略号…').clipped,undefined)
})
