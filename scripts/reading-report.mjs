// Recompute both rounds from the raw files. An interrupted run cannot
// silently borrow the missing measurements from a different experiment.
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {comparison,order,changePercent} from './reading-metrics.mjs'
export {metric,order} from './reading-metrics.mjs'

export function summarize(reports) {
  return comparison(reports,assert.ok)
}

export function markdown({environment:env,builds,samples,rounds,scope}) {
  const ms=v=>v?v.median+' / '+v.p95:'—'
  return [
    '# 阅读性能对照',
    '',scope+'。','',
    [env.os,env.systemVersion||env.release,env.arch,env.cpu,env.cores+' 核','Electron '+env.electron,
      'Node.js '+env.node,'1220 × 860','缩放 '+env.scale,'减弱动态效果'].join(' · '),'',
    '每份资源预热 3 次，计 30 次热打开。表内为中位数 / P95，单位为毫秒。负载为开始和结束时的一分钟平均值。','',
    '| 记录 | UTC | 50 KiB | 1 MiB | 稳定保存至提示 | 负载 |','| --- | --- | ---: | ---: | ---: | ---: |',
    ...samples.map(r=>'| ['+r.id+']('+r.id+'.json) | '+r.utc+' | '+ms(r[51200])+' | '+ms(r[1048576])+' | '+ms(r.refresh)+' | '+r.load1m.join(' / ')+' |'),
    '','| 轮次 | 1 MiB 中位数变化 | 1 MiB P95 变化 | 50 KiB P95 | 更新 P95 | 超标项 |','| --- | ---: | ---: | ---: | ---: | --- |',
    ...rounds.map(r=>'| '+r.round.toUpperCase()+' | '+changePercent(r,'median')+' | '+changePercent(r,'p95')+' | '+r.smallP95+' | '+r.updateP95+' | '+(r.missed.join('、')||'无')+' |'),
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
