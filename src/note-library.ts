import {t,isEnglish,itemCount,dateText} from '../shared/i18n'
import type {Mark} from './marks'

export const colors=['jade','honey','rose','sky']
export const labels=[t('青绿'),t('杏黄'),t('桃粉'),t('天蓝')]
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

const shortName=(path:string)=>path.split('/').at(-1)||t('快速入门.md')
// Show just enough parent folders to disambiguate files with the same name.
export function fileLabels(paths:string[]) {
  const byName=Map.groupBy(new Set(paths),shortName)
  const result=new Map<string,string>()
  for(const [name,group] of byName) {
    if(group.length===1) {result.set(group[0],name);continue}
    const parents=group.map(path=>path.split('/').slice(0,-1))
    let depth=1
    const limit=Math.max(...parents.map(p=>p.length))
    while(depth<limit && new Set(parents.map(p=>p.slice(-depth).join('/'))).size<group.length) depth++
    group.forEach((path,i)=>result.set(path,(parents[i].slice(-depth).join('/')||'/')+' / '+name))
  }
  return result
}

// Treat selections and user notes as text. A literal image or HTML tag
// inside a quote must not become active when the exported file is opened.
const escapeText=(s:string)=>s.replace(/\r\n?/g,'\n').replace(/([\\\x60*_[\]{}<>#|!~$])/g,'\\$1')
  .replace(/^([ \t]*)([-+=]|[0-9]+[.)])/gm,'$1\\$2')
export function notesMarkdown(marks:Mark[]) {
  const paths=Map.groupBy(marks,m=>m.path)
  const names=fileLabels([...paths.keys()])
  const lines=[t('# 墨阅摘录'),'',isEnglish()?itemCount(paths.size,'document')+' · '+itemCount(marks.length,'entry','entries'):
    paths.size+t(' 篇文档 · ')+marks.length+t(' 条记录'),'']
  for(const [path,items] of paths) {
    lines.push('## '+escapeText(names.get(path)!.replace(/[\r\n]+/g,' ')),'')
    for(const m of items) {
      const color=m.bookmark?'':labels[colors.indexOf(m.color)]
      const when=isEnglish() && m.updated?dateText(m.updated):localDate(m.updated)
      lines.push('**'+[m.bookmark?t('书签'):m.note?t('批注'):t('高亮'),color,when].filter(Boolean).join(' · ')+'**','')
      lines.push(...escapeText(m.quote).split('\n').map(s=>'> '+s),'')
      if(m.note) lines.push(escapeText(m.note),'')
    }
  }
  return lines.join('\n')
}
