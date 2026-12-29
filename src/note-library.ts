import type {Mark} from './marks'

export const colors=['jade','honey','rose','sky']
export const labels=['青绿','杏黄','桃粉','天蓝']
export const noFilters={file:'',color:'',kind:'',date:'',day:''}
export type Filters=typeof noFilters
export function localDate(ms?:number) {
  if(!ms || !Number.isFinite(ms)) return ''
  const d=new Date(ms)
  if(!Number.isFinite(d.getTime())) return ''
  const pair=(n:number)=>String(n).padStart(2,'0')
  return d.getFullYear()+'-'+pair(d.getMonth()+1)+'-'+pair(d.getDate())
}
export function filterMarks(marks:Mark[],query:string,filters:Filters,today=new Date()) {
  const key=query.trim().toLowerCase()
  const {file,color,kind,date,day}=filters
  const start=new Date(today)
  start.setHours(0,0,0,0)
  const days=Number(date)
  if(days>1) start.setDate(start.getDate()-days+1)
  return marks.filter(m=>{
    if(file && m.path!==file || color && (m.bookmark || m.color!==color)) return false
    if(kind==='bookmark'&&!m.bookmark || kind==='highlight'&&m.bookmark || kind==='note'&&!m.note) return false
    if(date==='undated' && m.updated) return false
    if(date==='day' && day && localDate(m.updated)!==day) return false
    if(days>0 && (!m.updated || m.updated<start.getTime() || m.updated>today.getTime())) return false
    return !key || [m.path,m.quote,m.note].some(value=>value.toLowerCase().includes(key))
  })
}

const shortName=(path:string)=>path.split('/').at(-1)||'快速入门.md'
// Show just enough parent folders to disambiguate files with the same name.
export function fileFolders(paths:string[]) {
  const byName=Map.groupBy(new Set(paths),shortName)
  const result=new Map<string,string>()
  for(const group of byName.values()) {
    if(group.length===1) continue
    const parents=group.map(path=>path.split('/').slice(0,-1))
    // A third file in an unrelated folder may already be unique at depth 1.
    let unresolved=group.map((_,i)=>i)
    for(let depth=1;unresolved.length;depth++) {
      const buckets=Map.groupBy(unresolved,i=>parents[i].slice(-depth).join('/')||'/')
      unresolved=[]
      for(const [folder,indices] of buckets) {
        if(indices.length===1) result.set(group[indices[0]],folder)
        else for(const i of indices) {
          if(depth>=parents[i].length) result.set(group[i],folder)
          else unresolved.push(i)
        }
      }
    }
  }
  return result
}
export function fileLabels(paths:string[]) {
  const folders=fileFolders(paths)
  return new Map(paths.map(path=>{
    const folder=folders.get(path)
    return [path,(folder?folder+' / ':'')+shortName(path)]
  }))
}

// Treat selections and user notes as text. A literal image or HTML tag
// inside a quote must not become active when the exported file is opened.
const escapeText=(s:string)=>s.replace(/\r\n?/g,'\n').replace(/([\\\x60*_[\]{}<>#|!~$])/g,'\\$1')
  .replace(/^([ \t]*)([-+=]|[0-9]+[.)])/gm,'$1\\$2')
export function notesMarkdown(marks:Mark[]) {
  const paths=Map.groupBy(marks,m=>m.path)
  const names=fileLabels([...paths.keys()])
  const lines=['# 墨阅摘录','',paths.size+' 篇文档 · '+marks.length+' 条记录','']
  for(const [path,items] of paths) {
    lines.push('## '+escapeText(names.get(path)!.replace(/[\r\n]+/g,' ')),'')
    for(const m of items) {
      const color=m.bookmark?'':labels[colors.indexOf(m.color)]
      const when=localDate(m.updated)
      lines.push('**'+[m.bookmark?'书签':m.note?'批注':'高亮',color,when].filter(Boolean).join(' · ')+'**','')
      lines.push(...escapeText(m.quote).split('\n').map(s=>'> '+s),'')
      if(m.note) lines.push(escapeText(m.note),'')
    }
  }
  return lines.join('\n')
}

export function isFeedback(m:Mark) {
  return !!m.path && !m.bookmark && m.feedback===true && !!m.note.trim()
}

export type FeedbackItem={mark:Mark,section:string,start:number}

export function feedbackFor(path:string,marks:Mark[],locate:(m:Mark)=>Omit<FeedbackItem,'mark'>|undefined) {
  const ready:FeedbackItem[]=[],pending:Mark[]=[]
  for(const mark of marks) {
    if(mark.path!==path || !isFeedback(mark)) continue
    const location=locate(mark)
    if(location) ready.push({mark,...location})
    else pending.push(mark)
  }
  ready.sort((a,b)=>a.start-b.start)
  return {ready,pending}
}

// A literal preview, including every line of multiline quotations. Never add
// file paths, nearby text, storage metadata or instructions for a recipient.
export function feedbackText(path:string,items:FeedbackItem[]) {
  const rows=items.filter(item=>item.mark.path===path && isFeedback(item.mark))
  if(!rows.length) return ''
  const clean=(s:string)=>s.replace(/[\u0000\u202a-\u202e\u2066-\u2069\ufeff]/g,'')
    .replace(/\r\n?|\u2028|\u2029/g,'\n')
  const label=(s:string)=>clean(s).replace(/\s+/g,' ').trim()
  const lines=(prefix:string,value:string)=>clean(value).split('\n').map(s=>'   '+prefix+'｜'+s).join('\n')
  const title='《'+label(shortName(path))+'》修改意见（'+rows.length+' 条）'
  const body=rows.map(({mark,section},i)=>[
    (i+1)+'. '+(label(section)||'开头'),lines('原文',mark.quote),lines('意见',mark.note)
  ].join('\n'))
  return [title,...body].join('\n\n')
}
