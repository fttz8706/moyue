import {t,locale,isEnglish} from '../shared/i18n'
type Font = {id:string,name:string,family:string}
export const presets:Font[]=[
  {id:'sans',name:t('系统黑体'),family:'var(--sans)'},
  {id:'serif',name:t('经典宋体'),family:'var(--serif)'},
  {id:'mono',name:t('等宽体'),family:'var(--mono), var(--sans)'}
]

// Both display names remain searchable. Never change the CSS family stored by older versions.
export const commonFonts=[
  ['PingFang SC','苹方'],['Songti SC','宋体'],['Kaiti SC','楷体'],['Yuanti SC','圆体'],
  ['Heiti SC','黑体'],['STFangsong','华文仿宋'],['STKaiti','华文楷体'],['STSong','华文宋体'],
  ['Hiragino Sans GB','冬青黑体'],['Microsoft YaHei','微软雅黑'],['SimSun','宋体（中易）'],
  ['Source Han Sans SC','思源黑体'],['Source Han Serif SC','思源宋体'],
  ['Noto Sans CJK SC','思源黑体'],['Noto Serif CJK SC','思源宋体'],
  ['Helvetica Neue'],['Avenir Next'],['Georgia'],['Iowan Old Style'],['Palatino'],
  ['Times New Roman'],['Arial'],['Menlo'],['Monaco'],['DejaVu Sans'],['DejaVu Serif']
]
function localFont(family:string):Font|undefined {
  // A font preference is also used in exported HTML. Accept plain names only.
  if(!family || family.length>150 || /[\u0000-\u001f"\\;{}<>]/u.test(family) || !family.trim()) return
  const match=commonFonts.find(([english,zh])=>english===family || zh===family)
  return {id:'local:'+family,name:match?.[isEnglish()?0:1] || family,family:'"'+family+'", var(--sans)'}
}
export function resolveFont(value:unknown):Font {
  if(typeof value==='string' && value.startsWith('local:')) return localFont(value.slice(6)) ?? presets[0]
  return presets.find(item=>item.id===value) ?? presets[0]
}
export function fontList(installed:string[]) {
  const collator=new Intl.Collator(locale.active,{numeric:true,sensitivity:'base'})
  const sorted=[...new Set(installed)].sort(collator.compare)
  const remaining=new Set(sorted)
  const common=[...presets]
  const ordered=isEnglish()?[...commonFonts].sort((a,b)=>Number(!!a[1])-Number(!!b[1])):commonFonts
  for (const [english,zh] of ordered) {
    const name=remaining.has(english)?english:zh
    if(!remaining.delete(name)) continue
    const font=localFont(name)
    if(font) common.push(font)
  }
  return [common,[...remaining].map(localFont).filter((item):item is Font=>!!item)]
}
