// These are assignments and field constraints. No observation is prefilled.
export const people=['MA','FB','MB','FA','MB','FB','MA','FA'].map(([tool,sample],i)=>({
  id:'P0'+(i+1),group:i<3?'偶尔读 Markdown':i<6?'经常审阅 Agent 文档':'墨阅编辑用户',
  rounds:[{tool,sample},{tool:tool==='M'?'F':'M',sample:sample==='A'?'B':'A'}],
  widths:i%2?[720,800]:[800,720]
}))
export const tools={M:'墨阅',F:'惯用工具'}
export const tasks=[
  ['budget','找到预算','能指出目标数字和表格依据，未误改原件。',['误入编辑','只看合计','没看懂表头','找不到预算']],
  ['footnote','脚注返回','一次返回后能指出原句。',['找不到脚注','重新滚动寻找','返回了另一处']],
  ['feedback','复制反馈','复述范围并粘贴核对过的两条意见。',['不清楚复制范围','遗漏反馈','带入多余内容','未核对粘贴结果']],
  ['updates','核对改动','找齐摘要、两项金额和整段删除。',['不清楚比较起点','找不到更新入口','误判未改内容','漏报改动']],
  ['back','回到原处','回到原段并说清提示是否保留。',['误点已看完','不知道提示是否保留','回错段落']]
]
export const hazards=[['edited','误改原件'],['lost','丢失输入'],['private','复制私人内容']]
export const changes=[['intro','新增摘要'],['money','两项金额'],['deleted','整段删除']]
export const safety=['无','有']
export const outcome=['独立完成','提示后完成','未完成']
export const machines={arm64:'Apple 芯片',x64:'Intel'}
// Positions are part of the saved format. Append new checks after the old
// ones so existing records keep their meaning and new fields start empty.
export const checks={
  V01:['Finder 冷启动直达正文','Finder 热打开指定文档','空格预览且最近记录不变','中文组词时外部保存后提交','中文组词时外部保存后取消',
    '选文、批注草稿与输入焦点保留','横滑从脚注返回原句','横滑宽表不后退','捏合缩放后仍在原处',
    'VoiceOver 读出当前章节','VoiceOver 读出更新类型、序号和总数','VoiceOver 读出待确认原因及复制反馈',
    '键盘切换区域并核对后返回','减弱动态效果下跳转无长动画','升级后收藏、批注、排版与草稿仍在','取消编辑后原件及修改时间不变',
    'R18 右栏保留选文与查找，确认后才载入更新','R19 原生备份、取消与冲突恢复不改原件','R20 同名文件与两栏对比，退出后保留进度'],
  R13:['本机中文语音与逐句高亮','本机英文语音与逐句高亮','选文、段落与跨句切换','暂停、继续与回到当前句','停止、切换文档与关闭窗口后静音'],
  V04:['主程序与内嵌组件 Developer ID 签名','Quick Look 扩展签名与权限','公证成功','票据装订及验证','干净环境首次打开','扩展注册及实际预览','架构、版本与校验清单']
}
export const equipment=[
  ['system','macOS 版本','version'],['build','系统构建号','systemBuild'],['app','应用版本','version'],
  ['digest','app.asar 摘要前 12 位','sha'],['ime','输入法',['系统拼音','系统双拼','系统注音','第三方中文']],
  ['profile','配置',['新配置','升级旧版','两者均测']],['motion','减弱动态效果',['开启','关闭','两者均测']],
  ['cold','冷启动毫秒','ms'],['hot','热打开毫秒','ms']
]
export const widths=[
  ['wrap','读到下一行',['顺畅','偶尔串行','经常串行']],['answer','查到的件数','count'],
  ['time','查数用秒','seconds'],['return','脚注返回',['一次回到原句','需要再找','未能返回']],
  ['comfort','舒适度',['1','2','3','4','5']]
]
export const version=1
const schema=new Map()
function fields(prefix,items) {
  for(const [id,,values] of items) schema.set(prefix+'.'+id,values)
}
for(const {id} of people) {
  schema.set(id+'.consent',['同意'])
  for(const tool of Object.keys(tools)) {
    const prefix=id+'.'+tool
    for(const [task,,,issues] of tasks) {
      schema.set(prefix+'.'+task,outcome)
      schema.set(prefix+'.'+task+'Issue',['无',...issues,'其他'])
    }
    for(const [key] of hazards) schema.set(prefix+'.'+key,safety)
    for(const [key] of changes) schema.set(prefix+'.'+key,['已找到','漏报'])
    schema.set(prefix+'.seconds','seconds')
    schema.set(prefix+'.errors','count')
  }
  for(const width of [720,800]) fields(id+'.'+width,widths)
}
for(const arch of Object.keys(machines)) {
  fields(arch,equipment)
  for(const [group,items] of Object.entries(checks)) items.forEach((_,i)=>schema.set(arch+'.'+group+i,['通过','未通过','受阻']))
}
const patterns={version:/^\d{1,3}\.\d{1,3}(?:\.\d{1,3})?$/,systemBuild:/^\d{1,3}[A-Z]\d{1,6}[a-z]?$/,
  sha:/^[a-f0-9]{12}$/i,count:/^(0|[1-9]\d{0,4})$/,seconds:/^\d{1,5}(\.\d{1,2})?$/,ms:/^[1-9]\d{0,6}$/}
export function allowed(key,value) {
  const rule=schema.get(key)
  if(!rule || typeof value!=='string') return false
  if(Array.isArray(rule)) return rule.includes(value)
  return patterns[rule].test(value) && (rule!=='seconds' || Number(value)>0)
}
function validate(record,arch) {
  if(!record || record.version!==version || Object.keys(record).length!==(arch?3:2) ||
    !record.values || typeof record.values!=='object' || Array.isArray(record.values)) throw Error('记录格式或版本不符')
  const values=record.values
  for(const [key,value] of Object.entries(values)) {
    if(!allowed(key,value)) throw Error('记录含未知字段或无效取值')
    if(arch && !key.startsWith(arch+'.')) throw Error('混入其他记录')
    if(key.startsWith('P') && values[key.split('.')[0]+'.consent']!=='同意') throw Error('缺少试读同意')
  }
  if(arch && (!values[arch+'.app'] || !values[arch+'.digest'])) throw Error('缺少应用版本或摘要')
  return values
}
export function parse(text) {
  return validate(JSON.parse(text))
}
export function encode(values) {
  return JSON.stringify({version,values:validate({version,values})},null,2)+'\n'
}
// A single-device file must never contain observations about people. Give it
// a separate shape so the full-record loader cannot replace a trial with it.
export function encodeDevice(values,arch) {
  if(!Object.hasOwn(machines,arch)) throw Error('未知设备')
  const selected=Object.fromEntries(Object.entries(values).filter(([key])=>key.startsWith(arch+'.')))
  const record={version,arch,values:selected}
  validate(record,arch)
  return JSON.stringify(record,null,2)+'\n'
}
export function mergeDevice(values,text) {
  const record=JSON.parse(text)
  const arch=record?.arch
  if(typeof arch!=='string' || !Object.hasOwn(machines,arch)) throw Error('未知设备')
  const device=validate(record,arch)
  for(const id of Object.keys(machines)) {
    for(const field of ['app','digest']) {
      const current=values[id+'.'+field]
      if(current && current.toLowerCase()!==device[arch+'.'+field].toLowerCase()) return null
    }
  }
  for(const [key,value] of Object.entries(device)) {
    if(values[key] && !key.endsWith('.digest') && values[key]!==value) return null
  }
  return {arch,values:{...device,...values}}
}
// Review the three groups independently. A preview can finish V01 without
// signing credentials, and an answered check can still be blocked or failed.
export function deviceSummary(values) {
  const records=Object.keys(machines).map(id=>{
    const missing=equipment.filter(([key])=>!allowed(id+'.'+key,values[id+'.'+key])).map(([field,label])=>({key:id+'.'+field,label}))
    const all=Object.entries(checks).flatMap(([group,items])=>
      items.map((label,i)=>{
        const key=id+'.'+group+i
        return {key,group,label,state:values[key]}
      }))
    const passed=Object.fromEntries(Object.keys(checks).map(group=>
      [group,all.filter(item=>item.group===group && item.state==='通过').length]))
    return {id,missing,all,passed,done:all.filter(item=>item.state).length}
  })
  const mismatch=['app','digest'].some(key=>{
    const a=values['arm64.'+key],b=values['x64.'+key]
    return a && b && a.toLowerCase()!==b.toLowerCase()
  })
  const complete=records.filter(r=>!r.missing.length && r.passed.V01===checks.V01.length).length
  return {records,mismatch,complete:mismatch?0:complete}
}

// Preserve the entered outcome, but apply the same safeguards when
// counting completed tasks in the live overview and the shared report.
export function taskOutcome(task,get) {
  const status=get(task)
  if(!status) return
  if(task==='updates' && !changes.every(([key])=>get(key)==='已找到') ||
    task==='feedback' && get('private')!=='无' || task==='budget' && get('edited')!=='无') return outcome[2]
  return status
}

// Offer a way back to incomplete pairs, without treating an untouched
// layout study as a missing part of a reading session (or vice versa).
export function incompletePairs(values) {
  const gaps=[]
  for(const {id} of people) {
    if(values[id+'.consent']!=='同意') continue
    for(const [page,groups] of [['reading',Object.keys(tools)],['width',['720','800']]]) {
      const fields=groups.map(group=>[...schema.keys()].filter(key=>key.startsWith(id+'.'+group+'.')))
      if(!fields.some(list=>list.some(key=>values[key]))) continue
      fields.forEach((list,i)=>{
        const missing=list.filter(key=>!allowed(key,values[key]))
        if(missing.length) gaps.push({id,page,group:groups[i],key:missing[0],count:missing.length})
      })
    }
  }
  return gaps
}

export function summarize(values) {
  const valid=(key)=>allowed(key,values[key])
  const complete=prefix=>[...schema.keys()].every(key=>!key.startsWith(prefix+'.') || valid(key))
  const counts={M:tasks.map(()=>0),F:tasks.map(()=>0)}
  const times={M:[],F:[]},errors={M:0,F:0},incidents=[],misses=[],finished=[],layout={720:[],800:[]}
  for(const {id,widths:sequence} of people) {
    if(!valid(id+'.consent')) continue
    for(const tool of Object.keys(tools)) {
      const prefix=id+'.'+tool
      const get=field=>values[prefix+'.'+field]
      for(const [key,label] of hazards) if(get(key)==='有') incidents.push([id,tool,label])
      for(const [key,label] of changes.slice(1)) if(get(key)==='漏报') misses.push([id,tool,label])
      for(const [i,[task]] of tasks.entries()) {
        if(taskOutcome(task,get)===outcome[0]) counts[tool][i]++
      }
      if(complete(prefix)) {
        if(changes.every(([key])=>get(key)==='已找到')) times[tool].push(Number(get('seconds')))
        errors[tool]+=Number(get('errors'))
      }
    }
    if(complete(id+'.M') && complete(id+'.F')) finished.push(id)
    // Only paired width observations contribute to the comparison.
    if(complete(id+'.720') && complete(id+'.800')) {
      for(const [order,w] of sequence.entries()) {
        const answers=Object.fromEntries(widths.map(([field])=>[field,values[id+'.'+w+'.'+field]]))
        layout[w].push({...answers,order})
      }
    }
  }
  const trial=incidents.length?'暂停试读，先排查风险':finished.length<8?'尚未完成八人试读':
    counts.M.every(n=>n>=7) && !misses.some(([,tool])=>tool==='M')?'达到试读目标，待复核':'未达到试读目标'
  return {counts,times,errors,incidents,misses,finished,trial,layout}
}

export const ruleFor=key=>schema.get(key)
