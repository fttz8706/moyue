// The offline handbook and the CLI must apply exactly the same rounding,
// integrity checks and limits to the four original measurement files.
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

// A small overrun and a result exactly on the limit can both round to
// 10.00%. Use the same integer-based decision as the per-round verdict.
export function changePercent(row,key,showSign=false) {
  const value=key==='median'?row.medianDelta:row.p95Delta
  const label=key==='median'?'1 MiB 中位数':'1 MiB P95'
  const rounded=value.toFixed(2)
  if(rounded==='10.00' && row.missed.includes(label)) return '超过 10%'
  return (showSign && value>0?'+':'')+rounded+'%'
}

const text=value=>typeof value==='string' && value.trim().length>0
const fields=['os','release','arch','cpu','cores','node','runs','warmup','experiment',
  'electron','systemVersion','scale','reducedMotion']
function validate(ok,reason) {
  if(!ok) throw Error(reason)
}

export function comparison(reports,check=validate) {
  const builds={},samples=[]
  let environment,previous=0
  for(const id of order) {
    const report=reports[id]
    check(report?.environment,'缺少记录 '+id)
    const {utc,app,...host}=report.environment
    const build=id.split('-')[0]
    const time=Date.parse(utc)
    check(time>previous && new Date(time).toISOString()===utc,'测量时间或次序不符 '+id)
    previous=time
    check(report.id===id,'测量文件与轮次不符 '+id)
    check([app,host.os,host.cpu,host.arch,host.release,host.electron,host.node,host.experiment].every(text) &&
      Number.isSafeInteger(host.cores) && host.cores>0,'测量环境不完整 '+id)
    check(host.os!=='darwin' || text(host.systemVersion),'缺少 macOS 版本')
    check(host.runs===30 && host.warmup===3 && Object.keys(host).every(k=>k==='window'||fields.includes(k)),
      '请使用正常构建，预热 3 次并测量 30 次')
    check(host.reducedMotion===true && Number.isFinite(host.scale) && host.scale>0 && Array.isArray(host.window) &&
      host.window.length===2 && host.window[0]===1220 && host.window[1]===860,'窗口尺寸、缩放或动态效果不符 '+id)
    environment??=host
    check(fields.every(key=>environment[key]===host[key]),'运行环境或测量批次不一致')
    const sha256=report.asarSha256
    check(typeof sha256==='string' && /^[a-f0-9]{64}$/.test(sha256),'构建摘要无效 '+id)
    builds[build]??={app,sha256}
    check(builds[build].app===app && builds[build].sha256===sha256,'构建在两轮之间发生变化')
    check(report.startMs>0 && Number.isFinite(report.startMs),'启动耗时无效 '+id)
    check(Array.isArray(report.load1m) && report.load1m.length===2 &&
      report.load1m.every(n=>Number.isFinite(n) && n>=0),'缺少负载记录 '+id)
    const row={id,utc,startMs:report.startMs,load1m:report.load1m}
    for(const key of ['51200','1048576',...(build==='candidate'||Object.hasOwn(report,'refresh')?['refresh']:[])]) {
      const series=report[key],values=series?.ms
      check(Array.isArray(values) && values.length===30 &&
        values.every(n=>Number.isFinite(n) && n>0 && Number.isSafeInteger(Math.round(n*1000)*22)),
        id+' 样本不完整 '+key)
      const computed=metric(values)
      check(Object.keys(series).length===3 && series.median===computed.median && series.p95===computed.p95 &&
        values.every((n,i)=>n===computed.ms[i]),id+' 汇总与原始样本不符 '+key)
      row[key]={median:computed.median,p95:computed.p95}
    }
    samples.push(row)
  }
  check(builds.main.sha256!==builds.candidate.sha256,'基线与候选为同一构建')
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
