import {comparison,order} from '../scripts/reading-metrics.mjs'
import {allowed,machines} from './protocol.mjs'

// Only read the four original runs. The report and summary can accompany a
// Finder selection, but neither can replace a run or supply a pass/fail flag.
export async function readMeasurements(files,expected) {
  const names=new Set(order.map(id=>id+'.json'))
  const selected=new Map()
  for(const file of files) {
    if(!names.has(file.name) && !['summary.json','report.md'].includes(file.name))
      throw Error('请选择同一个 reading 目录中的四份原始 JSON。')
    if(selected.has(file.name)) throw Error('有重复的文件名，请只选一批记录。')
    selected.set(file.name,file)
  }
  const reports={}
  for(const id of order) {
    const file=selected.get(id+'.json')
    if(!file) throw Error('缺少 '+id+'.json。中断的批次请重新测量。')
    if(file.size>128*1024) throw Error(id+'.json 过大，请核对原始记录。')
    try {reports[id]=JSON.parse(await file.text())}
    catch {throw Error('无法读取 '+id+'.json，请核对原始记录。')}
  }
  const {builds,environment,samples,rounds,withinLimits}=comparison(reports)
  const {os,arch,systemVersion}=environment
  const mac=os==='darwin'
  if(!Object.hasOwn(machines,arch) || mac && !allowed(arch+'.system',systemVersion))
    throw Error('请核对系统版本与运行架构。')
  for(const id of ['main','candidate']) {
    if(!allowed(arch+'.app',builds[id].app)) throw Error('请核对应用版本。')
    if(expected && expected[id]!==builds[id].sha256)
      throw Error((id==='main'?'基线':'候选')+'与本工具包的资源摘要不同，请选择配套记录。')
  }
  // Do not retain the individual timings or arbitrary input fields.
  return {builds,mac,arch,system:mac?systemVersion:undefined,samples,rounds,withinLimits,locked:!!expected}
}

// Compare against manually entered equipment, without copying a benchmark
// result into the Finder timings or marking any hardware check as passed.
export function compareDevice(batch,values) {
  if(!batch.mac) return
  const {arch,system,builds:{candidate}}=batch
  const rows=[
    ['system','macOS 版本',system],['app','应用版本',candidate.app],
    ['digest','资源摘要前 12 位',candidate.sha256.slice(0,12)]
  ].map(([field,label,expected])=>{
    const key=arch+'.'+field,entry=values[key]
    const valid=allowed(key,entry)
    // macOS may display 15.4 for 15.4.0. Keep application versions exact.
    const normalize=value=>field==='system'?value.replace(/^(\d+\.\d+)\.0$/,'$1'):value.toLowerCase()
    const state=!entry?'未填':!valid?'格式有误':normalize(entry)===normalize(expected)?'一致':'不一致'
    return {key,label,expected,recorded:valid?entry:'—',state}
  })
  return {rows,pending:rows.find(row=>row.state!=='一致')?.key}
}
