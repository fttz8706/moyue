// Recompute both rounds from the raw files. An interrupted run cannot
// silently borrow the missing measurements from a different experiment.
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const order=['main-a','candidate-a','candidate-b','main-b']

export function metric(values) {
  // Keep microsecond precision for the limits. Round only for display.
  const us=values.map(value=>Math.round(value*1000))
  const sorted=[...us].sort((a,b)=>a-b)
  return {
    median:(sorted[Math.floor(us.length/2)]+sorted[Math.ceil(us.length/2)-1])/2000,
    p95:sorted[Math.ceil(.95*us.length)-1]/1000,ms:us.map(value=>value/1000)
  }
}

export function summarize(reports) {
  const builds={},samples=[]
  let environment,previous=0
  for(const id of order) {
    const report=reports[id]
    assert.ok(report?.environment,'缺少记录 '+id)
    const {utc,app,...host}=report.environment
    const build=id.split('-')[0]
    assert.ok(Date.parse(utc)>previous,'测量次序不符 '+id)
    previous=Date.parse(utc)
    assert.equal(report.id,id,'测量文件与轮次不符')
    assert.ok(app && host.os && host.cpu && host.cores>0 && host.arch && host.release && host.electron && host.node && host.experiment)
    assert.ok(host.os!=='darwin' || host.systemVersion,'缺少 macOS 版本')
    assert.ok(!host.profile && !host.timeDomain && host.runs===30 && host.warmup===3,'请使用正常构建，预热 3 次并测量 30 次')
    assert.ok(host.reducedMotion && host.scale>0)
    assert.deepEqual(host.window,[1220,860])
    environment??=host
    assert.deepEqual(host,environment,'运行环境或测量批次不一致')
    assert.match(report.asarSha256,/^[a-f0-9]{64}$/)
    const identity={app,sha256:report.asarSha256}
    builds[build]??=identity
    assert.deepEqual(identity,builds[build],'构建在两轮之间发生变化')
    assert.ok(report.startMs>0 && Number.isFinite(report.startMs))
    assert.ok(report.load1m?.length===2 && report.load1m.every(n=>Number.isFinite(n) && n>=0))
    const row={id,utc,startMs:report.startMs,load1m:report.load1m}
    for(const key of ['51200','1048576',...(build==='candidate'||report.refresh?['refresh']:[])]) {
      const values=report[key]?.ms
      assert.ok(Array.isArray(values) && values.length===30 && values.every(n=>Number.isFinite(n) && n>0),id+' 样本不完整 '+key)
      const computed=metric(values)
      assert.deepEqual(report[key],computed,id+' 汇总与原始样本不符 '+key)
      row[key]={median:computed.median,p95:computed.p95}
    }
    samples.push(row)
  }
  assert.notEqual(builds.main.sha256,builds.candidate.sha256,'基线与候选为同一构建')
  const rounds=['a','b'].map(round=>{
    const base=reports['main-'+round][1048576]
    const current=reports['candidate-'+round]
    const large=current[1048576]
    const delta=key=>(large[key]/base[key]-1)*100
    const over=key=>Math.round(large[key]*2000)*10>Math.round(base[key]*2000)*11
    const missed=[]
    if(over('median')) missed.push('1 MiB 中位数')
    if(over('p95')) missed.push('1 MiB P95')
    if(current[51200].p95>400) missed.push('50 KiB P95')
    if(current.refresh.p95>2000) missed.push('更新 P95')
    return {round,medianDelta:delta('median'),p95Delta:delta('p95'),smallP95:current[51200].p95,
      updateP95:current.refresh.p95,missed}
  })
  return {environment,builds,samples,rounds,withinLimits:rounds.every(row=>!row.missed.length),
    scope:environment.os==='darwin'?'Mac 实测，待核对基线、设备及阅读位置保护':'非 Mac 诊断，R02 仍待 Mac 验收'}
}

export function markdown({environment:env,builds,samples,rounds,scope}) {
  const ms=v=>v?v.median+' / '+v.p95:'—'
  const percent=value=>value.toFixed(2)+'%'
  return [
    '# 阅读性能对照',
    '',scope+'。','',
    [env.os,env.systemVersion||env.release,env.arch,env.cpu,env.cores+' 核','Electron '+env.electron,
      'Node.js '+env.node,'1220 × 860','缩放 '+env.scale,'减弱动态效果'].join(' · '),'',
    '每份资源预热 3 次，计 30 次热打开。表内为中位数 / P95，单位为毫秒。负载为开始和结束时的一分钟平均值。','',
    '| 记录 | UTC | 50 KiB | 1 MiB | 稳定保存至提示 | 负载 |','| --- | --- | ---: | ---: | ---: | ---: |',
    ...samples.map(r=>'| ['+r.id+']('+r.id+'.json) | '+r.utc+' | '+ms(r[51200])+' | '+ms(r[1048576])+' | '+ms(r.refresh)+' | '+r.load1m.join(' / ')+' |'),
    '','| 轮次 | 1 MiB 中位数变化 | 1 MiB P95 变化 | 50 KiB P95 | 更新 P95 | 超标项 |','| --- | ---: | ---: | ---: | ---: | --- |',
    ...rounds.map(r=>'| '+r.round.toUpperCase()+' | '+percent(r.medianDelta)+' | '+percent(r.p95Delta)+' | '+r.smallP95+' | '+r.updateP95+' | '+(r.missed.join('、')||'无')+' |'),
    '','长文两项退步上限各为 10%，小文档和更新 P95 上限分别为 400 和 2000 毫秒。逐轮判断，百分比只在显示时取整。','',
    '## 应用版本和 app.asar SHA-256','',
    ...Object.entries(builds).map(([name,b])=>'- '+name+' '+b.app+' · '+b.sha256),
    '','请核对主分支 7938214 的构建来源。同一批次另记 Finder 冷启动、组合输入、选区保护和原位置续读结果。',''
  ].join('\n')
}

export async function reportFrom(dir) {
  const reports={}
  for(const id of order) reports[id]=JSON.parse(await readFile(join(dir,id+'.json'),'utf8'))
  const summary=summarize(reports)
  await writeFile(join(dir,'summary.json'),JSON.stringify(summary,null,2)+'\n')
  const text=markdown(summary)
  await writeFile(join(dir,'report.md'),text)
  console.log(text)
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length,3,'Usage: node scripts/reading-report.mjs test-results/reading-...')
  await reportFrom(process.argv[2])
}
