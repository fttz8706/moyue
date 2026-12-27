import {english} from './messages'
import type {LocaleInfo} from './locale'

// The preload receives a snapshot before any UI module runs. Main and worker
// configure their own copies. No translation pass ever touches user documents.
export let locale:LocaleInfo=typeof window!=='undefined' && window.reader?.locale ||
  {active:'zh-CN',systemLanguage:'en',language:'zh-CN',region:'zh-CN',automaticPaper:'A4',paper:'auto',spellcheck:false,textServices:false}
export function configureLocale(info:LocaleInfo) {
  locale=info
  numberFormat=undefined
  dateFormats.clear()
}
export const isEnglish=()=>locale.active==='en'
export type Message=keyof typeof english
export function t(key:Message,...args:(string|number)[]):string {
  const text=isEnglish()?english[key]:key
  return args.length ? text.replace(/\{(\d+)\}/g,(_,i)=>String(args[i])) : text
}
export function itemCount(n:number,singular:string,plural=singular+'s') {
  return number(n)+' '+(n===1?singular:plural)
}
let numberFormat:Intl.NumberFormat|undefined
export const number=(n:number)=>(numberFormat??=new Intl.NumberFormat(locale.region)).format(n)
const dateFormats=new Map<string,Intl.DateTimeFormat>()
export function dateText(date:Date|number,kind:'time'|'day'|'today'='day') {
  if(!Number.isFinite(+date)) return ''
  let fmt=dateFormats.get(kind)
  if(!fmt) {
    // Keep month and weekday names in the UI language, the order and clock
    // appropriate for the user's region. Never use this for persisted dates.
    const territory=new Intl.Locale(locale.region).maximize().region
    const language=new Intl.Locale(locale.active,{region:territory}).toString()
    const options:Intl.DateTimeFormatOptions=kind==='today'?{weekday:'long',month:'long',day:'numeric'}:
      kind==='day'?{dateStyle:'medium'}:{dateStyle:'medium',timeStyle:'short',hour12:locale.hour12}
    fmt=new Intl.DateTimeFormat(language,options)
    dateFormats.set(kind,fmt)
  }
  return fmt.format(date)
}
