import {metric,order} from '../scripts/reading-metrics.mjs'

// Fictitious boundary cases for the CLI and browser. Never ship observations
// or substitute simulated device timings for an actual Mac comparison.
export const testBuilds={main:'a'.repeat(64),candidate:'b'.repeat(64)}
export function measurements(builds=testBuilds,os='darwin') {
  const samples=n=>metric(Array(30).fill(n))
  return Object.fromEntries(order.map((id,i)=>{
    const main=id.startsWith('main')
    return [id,{id,startMs:500,load1m:[1,2],asarSha256:main?builds.main:builds.candidate,
      environment:{os,release:'test',cores:1,arch:'arm64',app:main?'2.4.3':'2.4.4',node:'test',
        electron:'test',cpu:'test',systemVersion:'15.4',experiment:'example',utc:new Date(10000+i*1000).toISOString(),
        runs:30,warmup:3,window:[1220,860],scale:1,reducedMotion:true},
      51200:samples(400),1048576:samples(main?1000:1100),...main?{}:{refresh:samples(2000)}}]
  }))
}
