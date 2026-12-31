import {test} from 'node:test'
import assert from 'node:assert/strict'
import {typeOfChange} from '../src/block-diff'
import {compareSources,lineDetails,sourceRows} from '../src/source-diff'

function check(a:string,b:string) {
  const diff=compareSources(a,b)
  const rebuilt:string[]=[]
  let cursor=0,next=0
  for(const change of diff.changes) {
    const {oldStart,oldEnd,start,end}=change
    assert.ok(oldStart>=cursor && start>=next && (oldStart<oldEnd || start<end))
    assert.deepEqual(diff.before.slice(cursor,oldStart),diff.after.slice(next,start))
    rebuilt.push(...diff.before.slice(cursor,oldStart),...diff.after.slice(start,end))
    cursor=oldEnd
    next=end
    const {rows}=sourceRows(diff,change,0)
    for(const row of rows) if(row.context) assert.equal(diff.before[row.before!],diff.after[row.after!])
  }
  rebuilt.push(...diff.before.slice(cursor))
  assert.deepEqual(rebuilt,diff.after)
  if(!diff.changes.length) assert.equal(a.replace(/\r\n?/g,'\n'),b.replace(/\r\n?/g,'\n'))
  return diff
}

test('compares exact Markdown lines, including link destinations, table amounts, indentation and a final newline',()=>{
  assert.deepEqual(compareSources('甲\r乙\r\n丙','甲\n乙\n丙').changes,[])
  const old=['# 方案','[路线](a.md)','保留','| 安保 | ¥12,800 |','~~~','  let n = 1','~~~','整段取消。','尾声'].join('\n')
  const next=old.replace('a.md','b.md').replace('12,800','17,600').replace('  let',' let').replace('整段取消。\n','')+'\n'
  const diff=check(old,next)
  assert.deepEqual(diff.changes.map(typeOfChange),['修改','修改','修改','删除','新增'])
  assert.deepEqual(check(next,old).changes.map(typeOfChange),['修改','修改','修改','新增','删除'])
  assert.equal(typeOfChange(check('','甲').changes[0]),'新增')
  assert.equal(typeOfChange(check('甲','').changes[0]),'删除')
  assert.equal(check('','').changes.length,0)
})
test('changed fragments preserve the original line and highlight complete amounts and emoji',()=>{
  const a='| 预算 | 12,800.00 元 |',b='| 预算 | 18,700.50 元 |'
  const runs=lineDetails(a,b)!
  assert.equal(runs.map(r=>r.before).join(''),a)
  assert.equal(runs.map(r=>r.after).join(''),b)
  assert.deepEqual(runs.filter(r=>r.before!==r.after),[{before:'12,800.00',after:'18,700.50'}])
  assert.deepEqual(lineDetails('欢迎 👩🏽‍💻 来访','欢迎 👩🏻‍💻 来访')?.filter(r=>r.before!==r.after),
    [{before:'👩🏽‍💻',after:'👩🏻‍💻'}])
  assert.equal(lineDetails('a'.repeat(300),'b'),undefined)
})
test('large repeated files fall back to bounded grouping and still cover every changed line',()=>{
  const body='空行\n'.repeat(1800)
  const d=check('一\n'+body+'路标\n'+body+'二','三\n'+body+'路标\n'+body+'四')
  assert.equal(d.grouped,true)
  assert.equal(d.changes.length,2)
  const changed=check('a\n'.repeat(109),'b\n'.repeat(121))
  const c=changed.changes[0]
  assert.equal(sourceRows(changed,c,0).pages,3)
  assert.equal(sourceRows(changed,c,1).rows[0].before,50)
  const last=sourceRows(changed,c,2).rows
  assert.equal(last.at(-2)?.after,120)
  assert.equal(last.at(-2)?.before,undefined)
  assert.ok(last.at(-1)?.context)
  assert.throws(()=>compareSources('1\n'.repeat(100000),'other'),/10 万行/)
  assert.deepEqual(compareSources('1\n'.repeat(100000),'1\n'.repeat(100000)).changes,[])
})
test('repeated text, moves and arbitrary blank lines reconstruct both source files without omissions',()=>{
  let seed=17
  function random(n:number) {
    seed=(seed*1664525+1013904223)>>>0
    return seed%n
  }
  const lines=['甲','乙','','甲','  ','# 二','~~~','a','b','🎯']
  const doc=()=>Array.from({length:random(35)},()=>lines[random(lines.length)]).join('\n')
  for(let i=0;i<600;i++) {
    const a=doc(),b=doc()
    check(a,b);check(b,a)
  }
})
