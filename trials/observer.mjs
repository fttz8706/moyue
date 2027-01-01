import {median,widthStats,trialReport,reportMarkdown} from './report.mjs'
import {readMeasurements,compareDevice} from './performance.mjs'
import {changePercent} from '../scripts/reading-metrics.mjs'
import {samples} from './samples.mjs'
import {people,tools,tasks,hazards,changes,widths,machines,equipment,checks,allowed,ruleFor,parse,encode,encodeDevice,mergeDevice,deviceSummary,summarize,incompletePairs} from './protocol.mjs'

const $=query=>document.querySelector(query)
const main=$('main'),notice=$('#notice')
let values={},person=people[0],arch='arm64',dirty=false,measurements
const element=(tag,text='',cls='')=>{
  const el=document.createElement(tag)
  el.textContent=text
  if(cls) el.className=cls
  return el
}
function box(parent,cls='',tag='div') {
  const el=element(tag,'',cls)
  parent.append(el)
  return el
}
function link(text,href) {
  const anchor=element('a',text)
  anchor.href=href
  return anchor
}
function button(text,run) {
  const el=element('button',text)
  el.onclick=run
  return el
}
function table(parent,heads,rows,repeatLabels=false) {
  const grid=box(box(parent,'scroll'),'','table')
  const header=grid.createTHead().insertRow()
  for(const head of heads) header.append(element('th',head))
  const body=grid.createTBody()
  for(const data of rows) {
    const row=body.insertRow()
    for(const text of data) {
      const cell=row.insertCell()
      cell.textContent=text
      if(repeatLabels && cell.cellIndex) {
        // The narrow layout stacks each run. Keep the native headers for
        // assistive technology and expose the repeated labels visually.
        const label=element('span',heads[cell.cellIndex],'run-label')
        label.setAttribute('aria-hidden','true')
        cell.prepend(label)
      }
    }
  }
}
function title(index,name,note) {
  main.append(element('div',index,'kicker'),element('h1',name),element('p',note))
}
function section(name,note,parent=main) {
  const card=box(parent,'','section')
  card.append(element('h2',name))
  if(note) card.append(element('p',note))
  return card
}
function details(parent,title,...lines) {
  const detail=box(parent,'','details')
  detail.append(element('summary',title),...lines.map(text=>element('p',text)))
  return detail
}
const unsaved='有未导出的记录，请在关闭前保存。'
function changed() {
  dirty=true
  notice.textContent=unsaved
  warn()
}
function warn() {
  const {incidents,misses}=summarize(values)
  // Never display the names of individual records alongside the report.
  if(location.hash==='#report' || location.hash==='#performance') {
    $('#warning').textContent=[
      incidents.length?'暂停试读。请先排查风险，核对原件、输入和复制内容。':'',
      misses.length?'已记录关键漏报，请核对金额和整段删除。':''
    ].join(' ').trim()
    return
  }
  $('#warning').textContent=[incidents.length?'暂停试读，先排查'+incidents.map(([id,tool,issue])=>id+' '+tools[tool]+' '+issue).join('、')+'。':'',
    misses.length?'关键漏报　'+misses.map(([id,tool,issue])=>id+' '+tools[tool]+' '+issue).join('、'):''].join(' ')
    .trim()
}
const formats={version:'如 15.4.1',systemBuild:'如 24E263',sha:'12 位十六进制',count:'非负整数',seconds:'秒，最多两位小数',ms:'正整数'}
function field(parent,key,name,context='') {
  const rule=ruleFor(key)
  const list=Array.isArray(rule)
  const label=box(parent,'field','label')
  label.append(element('span',name))
  const input=box(label,'',list?'select':'input')
  if(list) {
    input.add(new Option('未记录',''))
    for(const text of rule) input.add(new Option(text,text))
  } else {
    input.placeholder=formats[rule]
    input.autocomplete='off'
    input.maxLength=16
    if(rule==='count'||rule==='ms') input.inputMode='numeric'
    if(rule==='seconds') input.inputMode='decimal'
  }
  input.name=key
  input.setAttribute('aria-label',context+name)
  input.value=values[key]||''
  input.oninput=()=>{
    const value=input.value.trim()
    if(!value) delete values[key]
    else values[key]=value
    const invalid=!!value && !allowed(key,value)
    input.setAttribute('aria-invalid',String(invalid))
    input.setCustomValidity(invalid?'请输入'+formats[rule]:'')
    changed()
  }
  return input
}
function group(parent,prefix,rows,context) {
  const grid=box(parent,'grid')
  for(const [id,label] of rows) field(grid,prefix+'.'+id,label,context)
}
function chooser(rows,selected,select) {
  const group=box(main,'pills')
  for(const [id,label] of rows) {
    const option=button(label,()=>{
      select(id)
      render()
      main.querySelector('.pills [aria-pressed=true]').focus({preventScroll:true})
    })
    option.setAttribute('aria-pressed',String(selected===id))
    group.append(option)
  }
}
function reader() {
  chooser(people.map(p=>[p.id,p.id]),person.id,id=>person=people.find(p=>p.id===id))
  const {id,group}=person
  const row=box(main,'actions')
  const label=box(row,'','label')
  const consent=box(label,'','input')
  consent.type='checkbox'
  consent.name=id+'.consent'
  consent.checked=!!values[consent.name]
  label.append(id+' · '+group+' 已同意匿名记录')
  const fields=box(main)
  function toggle() {
    for(const el of fields.querySelectorAll('fieldset')) el.disabled=!consent.checked
  }
  consent.onchange=()=>{
    if(consent.checked) values[consent.name]='同意'
    else {
      const keys=Object.keys(values).filter(k=>k.startsWith(id+'.'))
      if(keys.length>1 && !confirm('撤回同意会清除此编号的试读和版心记录。已导出的副本需要另行删除。继续吗？')) {
        consent.checked=true
        return
      }
      for(const key of keys) delete values[key]
      fields.querySelectorAll('input,select').forEach(el=>{el.value='';el.removeAttribute('aria-invalid')})
    }
    toggle()
    changed()
  }
  return {fields,toggle}
}
function reading() {
  title('V03　/　观察','八人试读','先征得同意，再按编号取两份副本。一次只给读者看当前任务，主持人保管修订稿。')
  const {fields,toggle}=reader()
  const {id,rounds}=person
  for(const [i,{tool,sample}] of rounds.entries()) {
    const prefix=id+'.'+tool
    const {file,footnote,budget,intro,amounts,notes,target}=samples[sample]
    const pane=box(fields,'','fieldset')
    pane.append(element('h2','第'+(i?'二':'一')+'轮 · '+tools[tool]),element('p','试读 / '+id+' / '+(i+1)+' / '+file+'　·　任务卡 '+sample))
    const prompt=link('单独打开读者任务卡 ↗','任务卡/'+sample+'/1.html')
    prompt.target='_blank'
    prompt.rel='noopener'
    pane.append(prompt)
    details(pane,'主持人核对要点，勿向读者展示',
      '初稿合计 '+budget+'，尚未拆分费用。脚注提到'+footnote+'。反馈只含预算和场地容量的意见。',
      '读到「'+target+'」时，用「主持人 / 修订稿」里同名文件替换本轮副本。保留初稿供对照。',
      '摘要「'+intro+'」，费用分为 '+amounts.join(' 和 ')+'，合计不变。删除「'+notes[3][0]+'」',
      '从新稿可读开始计时，到找齐或放弃时结束。回到原处后未确认的更新仍保留。')
    for(const [key,label,criteria] of tasks) {
      const line=box(pane,'line'),desc=box(line)
      desc.append(element('h3',label),element('small',criteria))
      field(line,prefix+'.'+key,'结果',tools[tool]+label)
      field(line,prefix+'.'+key+'Issue','主要卡点',tools[tool]+label)
    }
    pane.append(element('h3','改动明细'))
    group(pane,prefix,[...changes,['seconds','核对用秒'],['errors','误判处数']],tools[tool])
    pane.append(element('h3','风险核对'))
    group(pane,prefix,hazards,tools[tool])
  }
  toggle()
}
function width() {
  title('V02　/　排版','版心对比','同一台设备和窗口，使用黑体 17 px、行高 1.9。只在阅读样式中切换页宽。舒适度从 1「费力」到 5「轻松」。')
  const {fields,toggle}=reader()
  for(const w of person.widths) {
    const pane=box(fields,'','fieldset')
    pane.append(element('h2',w+' px'),element('p','读《沿河流动图书馆》，找出楝树湾的站内待领件数。读完蓝筐脚注，回到刚才的那句话。'))
    group(pane,person.id+'.'+w,widths,w+' 像素')
  }
  toggle()
}
function performanceReview() {
  notice.textContent=dirty?unsaved:''
  title('R02　/　同机对照','性能复核','在本机从原始样本重算两轮结果。保留原始目录，复核结果只在当前页面中显示，不写入试读或设备记录。')
  const card=section('选择同一批测量','在 reading 结果目录中选取 main-a、candidate-a、candidate-b、main-b 四份 JSON。可以一并选中 summary.json 和 report.md，复核时会忽略这两份汇总。')
  const actions=box(card,'actions')
  const file=element('input')
  file.id='measurements'
  file.hidden=true
  file.type='file'
  file.accept='.json,.md'
  file.multiple=true
  const choose=button('选择测量文件',()=>file.click())
  choose.className='primary'
  const clear=button('清除复核结果',()=>{
    measurements=undefined
    show()
    choose.focus()
  })
  actions.append(choose,clear,file)
  const status=box(card,'','p')
  status.role='status'
  const result=box(main,'measurement-result')
  function show() {
    result.replaceChildren()
    clear.hidden=!measurements
    status.className=''
    status.textContent=''
    if(!measurements) return
    const failed=measurements.rounds.filter(r=>r.missed.length).map(r=>r.round.toUpperCase())
    status.textContent=(measurements.mac?'':'非 Mac 诊断。')+(failed.length?failed.join('、')+' 轮超标。':'两轮耗时均在阈值内。')+
      (measurements.locked?'两份资源摘要均与工具包一致。':'请另核对两份资源的完整摘要。')
    measurementDetails(result,measurements)
  }
  file.onchange=async()=>{
    const files=[...file.files]
    if(!files.length) return
    file.value=''
    measurements=undefined
    show()
    choose.disabled=true
    status.textContent='正在复核…'
    try {
      const data=await readMeasurements(files,MOYUE_READING_BUILDS)
      if(!file.isConnected) return
      measurements=data
      show()
    } catch(error) {
      status.className='danger'
      status.textContent='无法复核。'+error.message
    } finally {
      choose.disabled=false
      if(file.isConnected) choose.focus({preventScroll:true})
    }
  }
  show()
}
function measurementDetails(parent,batch) {
  const {mac,system,arch,samples,builds,rounds,withinLimits}=batch
  const platform=mac?'macOS '+system:'非 Mac 诊断'
  const summary=section(platform+' · '+arch,samples[0].utc.slice(0,19).replace('T',' ')+' UTC 开始。'+
    (mac?'请核对基线来源、机型、真实输入法、选区与原处续读。':'仅用于排查耗时，R02 仍待 Mac 实测。'),parent)
  table(summary,['构建','应用版本','资源摘要前 12 位'],[['main','基线'],['candidate','候选']]
    .map(([id,name])=>[name,builds[id].app,builds[id].sha256.slice(0,12)]))
  details(summary,'核对完整 SHA-256','基线　'+builds.main.sha256,'候选　'+builds.candidate.sha256)
  const results=section(withinLimits?'两轮耗时':'有指标超过阈值',
    '每轮单独判断。1 MiB 两项对照同轮基线，正数表示变慢。超标按原始精度判断。',parent)
  table(results,['检查项','上限','A 轮','B 轮'],[
    ['50 KiB 打开 P95','400 ms',...rounds.map(r=>r.smallP95+' ms')],
    ['1 MiB 中位数变化','+10%',...rounds.map(r=>changePercent(r,'median',true))],
    ['1 MiB P95 变化','+10%',...rounds.map(r=>changePercent(r,'p95',true))],
    ['保存至提示 P95','2,000 ms',...rounds.map(r=>r.updateP95+' ms')]
  ])
  for(const r of rounds) if(r.missed.length)
    results.append(element('p',r.round.toUpperCase()+' 轮超标　'+r.missed.join('、'),'danger'))
  const times=details(results,'查看四次运行的耗时和系统负载',
    '每项耗时均为中位数 / P95，单位为毫秒。负载为每次运行开始和结束时的一分钟平均值。')
  const ms=series=>series?series.median+' / '+series.p95:'—'
  table(times,['顺序','50 KiB 打开','1 MiB 打开','保存至提示','负载'],samples.map(r=>
    [r.id,ms(r[51200]),ms(r[1048576]),ms(r.refresh),r.load1m.join(' → ')]),true)
  const device=compareDevice(batch,values)
  if(!device) return
  const match=section('核对'+machines[arch]+'设备记录','按运行架构核对这三项资料。请另确认硬件和系统构建号，Finder 耗时仍需手动测量。',parent)
  table(match,['资料','本批测量','设备记录','核对结果'],device.rows.map(r=>[r.label,r.expected,r.recorded,r.state]))
  box(match,'actions').append(button(device.pending?'核对待确认资料':'查看设备记录',
    ()=>visitField(device.pending||arch+'.system')))
}
const deviceTitles={V01:'系统与阅读',R13:'本机朗读',V04:'签名与公证'}
function mac() {
  title('V01 · R13 · V04　/　实机','设备验收','每组记录对应一对设备和同一候选版本。换构建前先导出。未实测项保持空白，临时签名包不能勾选正式分发项。')
  chooser(Object.entries(machines),arch,id=>arch=id)
  const actions=box(main,'actions')
  const file=element('input')
  file.type='file'
  file.accept='.json'
  file.hidden=true
  file.onchange=async()=>{
    const chosen=file.files[0]
    if(!chosen) return
    file.value=''
    try {
      if(chosen.size>120000) throw Error()
      const result=mergeDevice(values,await chosen.text())
      if(!result) {
        notice.textContent='应用版本、摘要或已填内容有冲突。未合并，原记录已保留。'
        return
      }
      arch=result.arch
      values=result.values
      render()
      changed()
      if(location.hash==='#mac') notice.textContent='已合并'+machines[arch]+'记录。关闭前请导出完整记录。'
    } catch {
      notice.textContent='请选择单台设备导出的 JSON。当前内容已保留。'
    }
  }
  actions.append(button('仅导出'+machines[arch]+'记录',()=>{
    let text
    try {text=encodeDevice(values,arch)} catch {
      notice.textContent='请填好应用版本、摘要，并检查本台设备的输入格式。'
      return
    }
    download(text,'墨阅设备-'+arch)
    notice.textContent='已请求下载单台设备记录。此文件不含试读和版心记录。'
  }),button('合并设备记录',()=>file.click()),file,link('性能复核 →','#performance'))
  const profile=section(machines[arch]+' · 环境','应用摘要取安装包中 app.asar 的 SHA-256 前 12 位。冷、热打开从 Finder 双击计到正文可滚动。')
  group(profile,arch,equipment)
  for(const [key,items] of Object.entries(checks)) {
    const card=section(key+' · '+deviceTitles[key])
    const grid=box(card,'grid')
    items.forEach((text,i)=>field(grid,arch+'.'+key+i,text))
    if(key==='V01') details(card,'如何用临时副本核对 R18～R20',
      'R18　打开「设备与版心 / 分栏核对」中的主文和参考两份同名方案。两栏分别查找，在右栏选文。用「设备与版心 / 修订稿」中的同名文件只替换参考副本。检查提示出现前后的选区与查找结果，再点「载入新版」。',
      'R19　在测试账户写一条虚构批注，导出阅读备份，再修改这条批注。先取消恢复，检查记录未变。重新选择备份，核对两种冲突选择和重启结果。备份含路径和笔记，勿随验收记录分享。',
      'R20　从「更多」选择另一份同名方案，再直接对比两栏。核对金额和整段删除。退出后检查原阅读位置、查找结果与本轮更新记录。')
  }
}
function visitField(key,replace=false) {
  const [id,group]=key.split('.')
  const device=Object.hasOwn(machines,id)
  if(device) arch=id
  else person=people.find(p=>p.id===id)
  const page=device?'mac':group==='720'||group==='800'?'width':'reading'
  if(replace) history.replaceState(null,'','#'+page)
  else history.pushState(null,'','#'+page)
  render()
  const field=main.querySelector('[name="'+key+'"]')
  if(values[key] && !allowed(key,values[key])) field.setAttribute('aria-invalid','true')
  field.scrollIntoView({block:'center'})
  field.focus({preventScroll:true})
}
function deviceDetails(parent,{id,all,done,missing}) {
  const card=box(parent,'','details')
  card.append(element('summary',machines[id]+'　已记录 '+done+' / '+all.length+' 项 · '+(missing.length?'待补设备资料':'设备资料已填')))
  function pending(title,items) {
    if(!items.length) return
    card.append(element('h3',title+' · '+items.length+' 项'))
    const list=box(card,'pending-fields')
    for(const {key,group,label} of items) {
      const text=group?group+' · '+label:label
      const jump=button(text,()=>visitField(key))
      jump.setAttribute('aria-label',machines[id]+' · '+title+' · '+text)
      list.append(jump)
    }
  }
  pending('待补资料',missing)
  for(const state of ['未通过','受阻',undefined]) pending(state||'未测',all.filter(item=>item.state===state))
  if(!missing.length && all.every(item=>item.state==='通过')) card.append(element('p','全部检查已通过。'))
}
function overview() {
  const data=summarize(values)
  const hero=box(main,'hero')
  hero.append(element('div','墨阅　/　验收工作台','kicker'),element('h1','从一次完整阅读开始'),
    element('p','用两份虚构的方案做对照。只记录看到的操作，用完后保留匿名结果。'))
  const metrics=box(main,'metrics')
  function metric(page,label,value,caption) {
    const anchor=link('','#'+page)
    anchor.append(element('span',label),element('b',value),element('small',caption))
    metrics.append(anchor)
  }
  const {records,mismatch,complete}=deviceSummary(values)
  metric('reading','八人试读',data.finished.length+' / 8',data.trial)
  metric('width','版心对比',data.layout[720].length+' 组','两种宽度均有记录')
  metric('mac','设备验收',mismatch?'构建不同':complete+' / 2',mismatch?'请核对应用版本与摘要':'资料齐全且 V01 全部通过的设备')
  const pending=incompletePairs(values)
  if(pending.length) {
    const card=section('继续记录','选择一组，回到第一个未填或格式有误的字段。试读和版心分别统计。')
    const list=box(card,'pending-fields')
    for(const {id,page,group,key,count} of pending) {
      const name=page==='reading'?tools[group]:group+' px'
      list.append(button(id+' · '+name+' · 待补 '+count+' 项',()=>visitField(key)))
    }
  }
  const trial=section('独立完成情况','本表随录入更新，包含未完成两轮的记录，各项以 8 人为分母。墨阅每项至少 7 人独立完成，关键金额与整段删除不能漏报。出现风险先暂停试读。')
  trial.append(link('预览试读与版心汇总，下载 Markdown →','#report'))
  table(trial,['任务','墨阅','惯用工具','墨阅主要卡点'],tasks.map(([key,label],i)=>{
    const issues=people.map(({id})=>values[id+'.M.'+key+'Issue']).filter(n=>n && n!=='无')
    return [label,data.counts.M[i]+' / 8',data.counts.F[i]+' / 8',[...new Set(issues)].join('、')||'—']
  }))
  trial.append(element('small','按各工具已填完整的轮次统计。用时只计找齐三处者，误判计入所有完整轮次。'))
  table(trial,['工具','找齐人数','用时中位数（秒）','累计误判'],Object.entries(tools).map(([id,name])=>
    [name,data.times[id].length,median(data.times[id]),data.times[id].length||data.errors[id]?data.errors[id]:'—']))
  const layout=section('版心对照','仅纳入同一编号两种宽度都已填写的记录。查数时间只统计答对的记录，舒适度按 1 至 5 分。')
  table(layout,['宽度','查对数字','查数中位数（秒）','换行顺畅','一次返回','舒适度中位数'],
    [720,800].map(w=>[w+' px',...widthStats(data.layout[w])]))
  layout.append(element('small','记录少或结果不一致时保留 800 px。调整默认值前另行复核，不重置已有偏好。'))
  const mac=section('设备记录','表中显示通过项数和总项数。展开设备后，选择待补资料或检查项即可跳到对应字段。')
  if(mismatch) mac.append(element('p','两台设备的应用版本或资源摘要不同，请核对构建。','danger'))
  table(mac,['检查组',...records.map(r=>machines[r.id])],
    Object.entries(checks).map(([key,items])=>[key+' · '+deviceTitles[key],...records.map(r=>r.passed[key]+' / '+items.length)]))
  for(const record of records) deviceDetails(mac,record)
  const plan=section('试读安排','每人两轮，分别使用墨阅与惯用工具。A 为春日市集，B 为秋夜放映。按行找到对应的试读副本。')
  table(plan,['编号','读者','第一轮','第二轮','已记录两轮'],people.map(({id,group,rounds})=>
    [id,group,...rounds.map(r=>tools[r.tool]+' · '+r.sample),data.finished.includes(id)?'是':'—']))
  plan.append(link('打开准备说明','先读我.md'))
}
function report() {
  // Do not carry the last device name into a shared preview.
  notice.textContent=dirty?unsaved:''
  const data=trialReport(values)
  title('V03 · V02　/　预览',data.title,'只汇总已同意的记录。下载内容与下方表格一致，不含读者编号、分组、设备或逐条答案。人数少时请谨慎分享。')
  const actions=box(main,'actions')
  const save=button('下载 Markdown 汇总',()=>{
    download(reportMarkdown(data),data.title,'md')
    notice.textContent='已请求下载汇总。如需继续录入，请另用页首「导出记录」保留完整 JSON。'
  })
  save.className='primary'
  save.disabled=!!data.invalid || !data.available
  actions.append(save)
  if(data.invalid) actions.append(button('修正记录格式',()=>visitField(data.invalid)))
  else if(!data.available) actions.append(element('small','完成任一组试读或版心对比后可下载。风险和关键漏报可随时导出。'))
  else actions.append(link('返回总览继续记录','#overview'))
  for(const {title:heading,note,heads,rows} of data.sections) {
    const card=section(heading,note)
    if(rows.length) table(card,heads,rows)
  }
}
const pages={overview,reading,width,mac,report,performance:performanceReview}
function render() {
  const page=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'overview'
  for(const anchor of document.querySelectorAll('nav a')) {
    if(anchor.hash==='#'+page) anchor.setAttribute('aria-current','page')
    else anchor.removeAttribute('aria-current')
  }
  main.replaceChildren()
  pages[page]()
  warn()
}
window.addEventListener('hashchange',()=>{
  render()
  window.scrollTo(0,0)
  main.focus({preventScroll:true})
})
window.addEventListener('beforeunload',event=>{
  if(dirty) {
    event.preventDefault()
    event.returnValue=true
  }
})
$('#save').onclick=()=>{
  let text
  try {text=encode(values)} catch {
    const key=Object.keys(values).find(k=>!allowed(k,values[k]))
    if(key) visitField(key,true)
    notice.textContent='有记录格式不正确，请修正后再导出。'
    return
  }
  download(text,'墨阅试读')
  dirty=false
  notice.textContent='已请求下载匿名记录。关闭前请确认文件已保存。'
}
function download(text,name,format='json') {
  const url=URL.createObjectURL(new Blob([text],{type:format==='md'?'text/markdown;charset=utf-8':'application/json'}))
  const anchor=link('',url)
  anchor.download=name+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+format
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
const file=$('#import')
$('#load').onclick=()=>file.click()
file.onchange=async()=>{
  const chosen=file.files[0]
  if(!chosen) return
  file.value=''
  try {
    if(chosen.size>120000) throw Error()
    const next=parse(await chosen.text())
    if(Object.keys(values).length && !confirm('载入会替换当前页面的记录，未导出的内容将丢失。继续吗？')) return
    values=next
    dirty=false
    render()
    notice.textContent='已载入记录。'
  } catch {
    notice.textContent='无法载入。请选择本手册导出的 JSON 记录，当前内容已保留。'
  }
}
render()
