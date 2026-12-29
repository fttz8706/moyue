import assert from 'node:assert/strict'
import {test} from 'node:test'
import {changeHistory} from '../src/change-history'
import {blockKey, differences,typeOfChange} from '../src/block-diff'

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
  for(const path of paths) h.compare(path,{keys:[-13,4,88],excerpts:['保密的旧标题','备选场地','预算']})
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
