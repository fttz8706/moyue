type Font = {id:string,name:string,family:string}
type Layout = {font:string,size:number,spacing:number,width:number}
export const readingStyles={
  technical:{font:'sans',size:16,spacing:1.6,width:980},
  article:{font:'serif',size:18,spacing:2.2,width:720},
  report:{font:'sans',size:18,spacing:1.9,width:800}
}

// The four existing settings remain the reader's custom layout, including
// on upgrade. Trying another preset only changes which layout is displayed.
export function readingLayout(settings:Layout & {preset?:string}):Layout {
  const key=settings.preset
  return key && Object.hasOwn(readingStyles,key)?readingStyles[key as keyof typeof readingStyles]:settings
}
export function customize(settings:Layout & {preset?:string},change:Partial<Layout>) {
  const current=readingLayout(settings)
  if((Object.keys(change) as (keyof Layout)[]).every(k=>current[k]===change[k])) return
  Object.assign(settings,current,change,{preset:'custom'})
}

export const presets:Font[]=[
  {id:'sans',name:'系统黑体',family:'var(--sans)'},
  {id:'serif',name:'经典宋体',family:'var(--serif)'},
  {id:'mono',name:'等宽体',family:'var(--mono), var(--sans)'}
]

// Use Chinese names in the picker and retain the installed name for CSS and search.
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
  return {id:'local:'+family,name:match?.[1] || family,family:'"'+family+'", var(--sans)'}
}
export function resolveFont(value:unknown):Font {
  if(typeof value==='string' && value.startsWith('local:')) return localFont(value.slice(6)) ?? presets[0]
  return presets.find(item=>item.id===value) ?? presets[0]
}
export function fontList(installed:string[]) {
  const collator=new Intl.Collator('zh-Hans-CN',{numeric:true,sensitivity:'base'})
  const sorted=[...new Set(installed)].sort(collator.compare)
  const remaining=new Set(sorted)
  const common=[...presets]
  for (const [english,zh] of commonFonts) {
    const name=remaining.has(english)?english:zh
    if(!remaining.delete(name)) continue
    const font=localFont(name)
    if(font) common.push(font)
  }
  return [common,[...remaining].map(localFont).filter((item):item is Font=>!!item)]
}
