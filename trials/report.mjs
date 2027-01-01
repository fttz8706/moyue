// Build only aggregate cells. The preview and the Markdown file consume
// the same rows, never the original participant or device records.
import {allowed,people,tools,tasks,changes,hazards,outcome,taskOutcome,summarize} from './protocol.mjs'

export function median(list) {
  if(!list.length) return '—'
  const sorted=list.map(Number).sort((a,b)=>a-b)
  // Durations have at most two decimals. Use hundredths to round ties consistently.
  const mid=Math.floor(sorted.length/2)
  if(sorted.length%2) return String(sorted[mid])
  return String(Math.round((Math.round(sorted[mid-1]*100)+Math.round(sorted[mid]*100))/2)/100)
}
const rate=(n,total)=>total?n+' / '+total:'—'
const correct=row=>Number(row.answer)===17
export function widthStats(rows) {
  const right=rows.filter(correct)
  const count=(key,value)=>rate(rows.filter(row=>row[key]===value).length,rows.length)
  return [rate(right.length,rows.length),median(right.map(r=>r.time)),count('wrap','顺畅'),
    count('return','一次回到原句'),median(rows.map(r=>r.comfort))]
}

function layoutNote(layout) {
  const left=layout[720]
  if(!left.length) return '尚无成对记录。两种宽度都填完后才纳入比较。'
  const times=[[],[]]
  let faster=0
  for(const [i,a] of left.entries()) {
    const b=layout[800][i]
    if(!correct(a) || !correct(b)) continue
    const [first,second]=a.order===0?[a,b]:[b,a]
    times[0].push(first.time)
    times[1].push(second.time)
    if(Number(second.time)<Number(first.time)) faster++
  }
  const n=times[0].length,first720=left.filter(row=>row.order===0).length
  const speed=n?'两次都答对的 '+n+' 人中，第一次、第二次查数用时中位数分别为 '+median(times[0])+' 秒和 '+median(times[1])+
    ' 秒，'+faster+' 人第二次更快。':'尚无两次都答对的记录，暂不能比较先后用时。'
  return '共 '+left.length+' 组成对记录。先读 720 px 的有 '+first720+' 人，先读 800 px 的有 '+(left.length-first720)+' 人。'+speed+
    '第二次可能因熟悉文章而更快。结合正确率、换行、脚注返回和舒适度复核，证据不足时保留 800 px。'
}

export function trialReport(values) {
  const {finished,trial,incidents,misses,layout}=summarize(values)
  const n=finished.length
  const groups=Object.entries(tools).map(([tool,name])=>{
    const get=id=>key=>values[id+'.'+tool+'.'+key]
    const all=people.filter(({id})=>values[id+'.consent']==='同意').map(({id})=>get(id))
    return {name,all,pairs:finished.map(get)}
  })
  const sections=[]
  function add(title,note,heads=[],rows=[]) {sections.push({title,note,heads,rows})}

  const alerts=[...hazards,...changes.slice(1)].map(([key,label])=>[
    (key==='money'||key==='deleted'?'漏报':'')+label,...groups.map(({all})=>{
      const answered=all.map(get=>get(key)).filter(Boolean)
      return rate(answered.filter(x=>x==='有'||x==='漏报').length,answered.length)
    })
  ])
  const observed=alerts.some(row=>row.slice(1).some(value=>value!=='—'))
  const warning=incidents.length?'暂停试读，先排查误改、输入丢失或私人内容误带。':''
  add('风险与关键漏报',observed?
    warning+'每格为发生人数 / 该项已记录人数，含未完成两轮的记录。横线表示没有记录。':
    '尚无风险或关键漏报的观察记录。',['事项',...Object.values(tools)],observed?alerts:[])

  const decisions=tasks.flatMap(([key,label])=>groups.map(({name,pairs})=>{
    const results=pairs.map(get=>taskOutcome(key,get))
    return [label,name,...outcome.map(item=>results.filter(x=>x===item).length)]
  }))
  add('V03 · 八人试读',trial+'。已完整记录两轮 '+n+' / 8 人。'+(n?
    '以下任务、改动和卡点只统计这批人。墨阅每项至少 7 人独立完成，金额和整段删除零漏报。误改原件、误带私人内容或漏报改动的对应任务按未完成计。':
    '同一位读者用两种工具都完成记录后，才计入任务、改动和卡点统计。'),
    ['任务','工具',...outcome],n?decisions:[])

  if(n) {
    add('核对改动','从新稿可读计到找齐或放弃。用时只统计找齐三处的记录，误判累计所有完整轮次。',
      ['工具','全部找到','用时中位数（秒）','漏报摘要','漏报金额','漏报整段删除','累计误判处数'],
      groups.map(({name,pairs})=>{
        const found=pairs.filter(get=>changes.every(([key])=>get(key)==='已找到'))
        return [name,rate(found.length,n),median(found.map(get=>get('seconds'))),
          ...changes.map(([key])=>pairs.filter(get=>get(key)==='漏报').length),
          pairs.reduce((sum,get)=>sum+Number(get('errors')),0)]
      }))
    const issues=[]
    for(const [key,label] of tasks) {
      const tally=new Map()
      for(const [index,{pairs}] of groups.entries()) for(const get of pairs) {
        const issue=get(key+'Issue')
        if(issue==='无') continue
        if(!tally.has(issue)) tally.set(issue,[0,0])
        tally.get(issue)[index]++
      }
      for(const [issue,counts] of tally) issues.push([label,issue,...counts])
    }
    add('主要卡点',issues.length?'每项任务每人每种工具只记一个主要卡点。':'完整轮次中没有记录卡点。',
      ['任务','卡点',...Object.values(tools)],issues)
  }
  const paired=layout[720].length
  add('V02 · 版心对比',layoutNote(layout)+(paired?' 用时仅计答对者，舒适度为 1 至 5 分。':''),
    ['宽度','查数正确','用时中位数（秒）','换行顺畅','一次返回原句','舒适度中位数'],
    paired?[720,800].map(w=>[w+' px',...widthStats(layout[w])]):[])
  const invalid=Object.keys(values).find(key=>key.startsWith('P') && !allowed(key,values[key]))
  const available=!!(n||paired||incidents.length||misses.length)
  return {title:'墨阅试读汇总',sections,invalid,available}
}

export function reportMarkdown(report) {
  if(report.invalid || !report.available) throw Error('请先核对试读记录')
  const lines=['# '+report.title]
  for(const {title,note,heads,rows} of report.sections) {
    lines.push('','## '+title,'',note)
    if(rows.length) {
      const row=cells=>'| '+cells.join(' | ')+' |'
      lines.push('',row(heads),row(heads.map(()=>'---')),...rows.map(row))
    }
  }
  return lines.join('\n')+'\n'
}
