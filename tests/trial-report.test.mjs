import assert from 'node:assert/strict'
import {test} from 'node:test'
import {incompletePairs,changes,hazards,tasks,encode,parse} from '../trials/protocol.mjs'
import {median,reportMarkdown,trialReport} from '../trials/report.mjs'

// Only synthetic records. Keep them out of the offline kit and saved reports.
function round(id,tool,seconds) {
  const data={[id+'.consent']:'同意'}
  const prefix=id+'.'+tool+'.'
  for(const [name] of tasks) {
    data[prefix+name]='独立完成'
    data[prefix+name+'Issue']='无'
  }
  for(const [key] of changes) data[prefix+key]='已找到'
  for(const [key] of hazards) data[prefix+key]='无'
  data[prefix+'seconds']=String(seconds)
  data[prefix+'errors']='0'
  return data
}
function width(id,w,time,answer='17') {
  const prefix=id+'.'+w+'.'
  return {[id+'.consent']:'同意',[prefix+'wrap']:'顺畅',[prefix+'time']:String(time),
    [prefix+'answer']:answer,[prefix+'comfort']:'4',[prefix+'return']:'一次回到原句'}
}

test('report compares complete pairs, guards independent results and excludes individual records',()=>{
  const data={...round('P01','M',9),...round('P01','F',30),...round('P02','M',15),...round('P02','F',25),
    ...round('P03','M',9876),'P03.M.budgetIssue':'误入编辑','P03.M.errors':'451',
    'P02.M.budget':'提示后完成','P02.M.budgetIssue':'没看懂表头','P02.F.budgetIssue':'没看懂表头',
    'P02.M.money':'漏报','P01.F.deleted':'漏报','P01.F.errors':'3',
    'arm64.app':'2.4.4','arm64.digest':'abc123456789','arm64.ime':'系统拼音'}
  const values=Object.freeze(parse(encode(data)))
  const report=trialReport(values)
  const exported=reportMarkdown(report)
  assert.match(exported,/已完整记录两轮 2 \/ 8 人/)
  assert.ok(exported.includes('| 找到预算 | 墨阅 | 1 | 1 | 0 |'))
  assert.ok(exported.includes('| 核对改动 | 墨阅 | 1 | 0 | 1 |'))
  assert.ok(exported.includes('| 墨阅 | 1 \/ 2 | 9 | 0 | 1 | 0 | 0 |'))
  assert.ok(exported.includes('| 惯用工具 | 1 \/ 2 | 25 | 0 | 0 | 1 | 3 |'))
  assert.ok(exported.includes('| 找到预算 | 没看懂表头 | 1 | 1 |'))
  assert.doesNotMatch(exported,/P0\d|abc123|arm64|系统拼音|2\.4\.4|9876|451|误入编辑|偶尔读|同意|\.M\./)
  for(const section of report.sections) for(const cells of section.rows) {
    assert.equal(cells.length,section.heads.length)
    assert.ok(exported.includes('| '+cells.join(' | ')+' |'))
  }
})

test('incomplete safety incidents and critical misses remain reportable before a pair finishes',()=>{
  const note={'P06.consent':'同意','P06.F.private':'有','P06.M.deleted':'漏报'}
  const report=trialReport(note)
  assert.ok(report.available)
  const text=reportMarkdown(report)
  assert.match(text,/暂停试读/)
  assert.ok(text.includes('| 复制私人内容 | — | 1 / 1 |'))
  assert.ok(text.includes('| 漏报整段删除 | 1 / 1 | — |'))
  assert.doesNotMatch(text,/P06|惯用工具 ·|核对改动 \| 墨阅/)
  assert.equal(trialReport({...note,'P06.F.private':'无'}).available,true)
  for(const values of [{},{...note,'P06.consent':''},{...round('P02','F',45)},{'x64.V010':'通过'}]) {
    const empty=trialReport(values)
    assert.equal(empty.available,false)
    assert.throws(()=>reportMarkdown(empty))
  }
})

test('durations round to hundredths and an unobserved risk is never shown as zero',()=>{
  assert.equal(median([]),'—')
  assert.equal(median([1.01,'1.00']),'1.01')
  assert.equal(median([2,10,'1.00']),'2')
  const text=reportMarkdown(trialReport({...width('P01',720,4),...width('P01',800,6)}))
  assert.match(text,/尚无风险或关键漏报的观察记录/)
  assert.doesNotMatch(text,/\| 误改原件 \||\| 丢失输入 \|/)
})

test('width results require pairs, omit incorrect timings and account for both reading orders',()=>{
  const data={...width('P01',800,11.5),...width('P01',720,8),...width('P02',720,20),...width('P02',800,21),
    ...width('P03',800,40),...width('P03',720,9999,'980'),...width('P04',720,3333)}
  const text=reportMarkdown(trialReport(parse(encode(data))))
  assert.ok(text.includes('| 720 px | 2 / 3 | 14 | 3 / 3 | 3 / 3 | 4 |'))
  assert.ok(text.includes('| 800 px | 3 / 3 | 21 | 3 / 3 | 3 / 3 | 4 |'))
  assert.match(text,/先读 720 px 的有 1 人，先读 800 px 的有 2 人/)
  assert.match(text,/两次都答对的 2 人中，.*15.75 秒和 14.5 秒，1 人第二次更快/)
  assert.match(text,/熟悉文章/)
  assert.doesNotMatch(text,/P0\d|9999|3333|980/)
  const invalid=trialReport({...data,'P04.720.time':'bad input'})
  assert.equal(invalid.invalid,'P04.720.time')
  assert.throws(()=>reportMarkdown(invalid))
  assert.equal(trialReport({...width('P01',720,3),...width('P02',800,4)}).available,false)
})

test('follow-ups target the first missing or invalid field per started study and tool',()=>{
  assert.deepEqual(incompletePairs({'P01.consent':'同意'}),[])
  const data={...round('P01','M',9),...width('P02',800,11),'P02.800.time':'0'}
  const gaps=incompletePairs(data)
  assert.deepEqual(gaps.map(item=>[item.key,item.count]),[['P01.F.budget',18],['P02.720.wrap',5],['P02.800.time',1]])
  assert.deepEqual(incompletePairs({...data,...round('P01','F',8),...width('P02',720,16),'P02.800.time':'12'}),[])
  assert.deepEqual(incompletePairs({...data,'P02.consent':''}),gaps.slice(0,1))
})
