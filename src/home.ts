import {$,el,control,nameOf} from './ui'
import {icon,type Icon} from './icons'
import {savedPlaces,type Place} from './places'
import {reveal} from './motion'
import {fileFolders,localDate} from './note-library'
import type {Mark} from './marks'
import type {Command} from '../native/shared'

type Shelf='recent'|'later'|'stars'|'notes'
type Entry={path:string,directory?:boolean,mark?:Mark}
const labels:Record<Shelf,string>={recent:'最近打开',later:'稍后阅读',stars:'我的收藏',notes:'最近批注'}
const parent=(path:string)=>path.split('/').slice(-3,-1).join(' / ') || '/'
const dateLabel=(ms:number)=>{
  const now=new Date(),yesterday=new Date()
  yesterday.setDate(now.getDate()-1)
  const date=localDate(ms)
  return date===localDate(+now)?'今天':date===localDate(+yesterday)?'昨天':date
}
const percent=(place?:Place)=>place && place.ratio>=1?100:Math.min(99,Math.max(0,Math.round((place?.ratio||0)*100)))
const title=(path:string)=>nameOf(path).replace(/\.(?:md|markdown|mdown|mkd|mkdn|mdwn|mdtxt|txt)$/i,'')||nameOf(path)

export function homeScreen(actions:{
  changes:(path:string)=>string,
  recent:()=>string[],later:()=>string[],stars:()=>Entry[],marks:()=>Mark[],
  command:(cmd:Command)=>void,open:(path:string,mark?:Mark)=>void,canReturn:()=>boolean,
  close:()=>void,restart:(path:string)=>void,star:(path:string,directory?:boolean)=>void,toggleLater:(path:string)=>void,
  remove:(path:string)=>Promise<void>
}) {
  const home=$('#home'),reader=$('#reader')
  const homeButton=$('#show-home')
  const top=el('div','','home-top drag'),scroll=el('div','','home-scroll')
  const sheet=el('div','','home-sheet'),cover=el('section','','home-cover')
  const tabs=el('div','','home-tabs'),list=el('div','','home-list')
  const sections=new Map<Shelf,HTMLButtonElement>()
  let shelf:Shelf='recent',limit=24
  const button=(glyph:Icon,text:string,run:()=>void)=>{
    const b=control(glyph,text,run,16)
    b.append(text)
    return b
  }
  const side=control('PanelLeft','显示侧边栏',()=>actions.command('sidebar'),18)
  side.className='home-sidebar'
  const back=button('ChevronLeft','返回文档',actions.close)
  back.id='home-return'
  const guide=button('BookOpen','快速入门',()=>actions.command('guide'))
  const appearance=el('button','Aa','aa')
  appearance.title='阅读样式  ⌘T'
  appearance.ariaLabel='阅读样式'
  appearance.onclick=()=>actions.command('appearance')
  const today=el('time')
  top.append(side,back,today,guide,appearance)
  sheet.append(cover,tabs,list)
  scroll.append(sheet)
  home.append(top,scroll)
  tabs.role='group'
  tabs.ariaLabel='阅读列表'
  for(const tab of Object.keys(labels) as Shelf[]) {
    const b=el('button',labels[tab])
    b.dataset.shelf=tab
    b.onclick=()=>{
      shelf=tab
      limit=24
      refresh()
      reveal(list,[{opacity:.55,translate:'0 3px'},{opacity:1,translate:'none'}],165)
    }
    tabs.append(b)
    sections.set(tab,b)
  }
  function hero(places:Record<string,Place>) {
    const path=actions.recent()[0]
    const place=path?places[path]:undefined
    const rate=percent(place)
    const badge=el('div','','home-kicker')
    badge.append(icon('BookOpen',16),path?'上次阅读':'墨阅')
    const notice=path && actions.changes(path)
    if(notice) badge.append(el('small',notice))
    const heading=el('h1',path?title(path):'打开一篇文档')
    heading.title=path||''
    const sub=el('div','','cover-sub')
    const buttons=el('div','','cover-actions')
    if(path) {
      const folder=fileFolders(actions.recent()).get(path)
      const extra=el('span',folder||parent(path))
      extra.title=path
      sub.append(extra)
      if(rate) {
        const track=el('span','','cover-track')
        const fill=el('i')
        fill.style.width=rate+'%'
        track.append(fill)
        sub.append(track,el('small',rate+'%'))
      }
      const resume=el('button',rate===100?'回到文末':place?'继续阅读':'打开文档','cover-main')
      resume.id='home-resume'
      if(folder) resume.ariaLabel=resume.textContent+'，'+folder+' / '+nameOf(path)
      resume.append(icon('ArrowRight',16))
      resume.onclick=()=>actions.open(path)
      buttons.append(resume)
      if(rate===100) {
        const start=el('button','从头再读','cover-more')
        start.onclick=()=>actions.restart(path)
        buttons.append(start)
      }
    } else {
      sub.textContent='拖入 Markdown 文件或文件夹，也可以从 Mac 上选择。'
      const first=button('FileText','打开文件',()=>actions.command('open'))
      first.className='cover-main'
      const more=button('FolderOpen','打开文件夹',()=>actions.command('folder'))
      more.className='cover-more'
      buttons.append(first,more)
    }
    cover.replaceChildren(badge,heading,sub,buttons)
  }
  function row({path,directory,mark}:Entry,folder:string,place?:Place) {
    const line=el('div','','home-row')
    const main=el('button','','home-link')
    main.title=path
    main.onclick=()=>actions.open(path,mark)
    const glyph=el('i')
    glyph.append(icon(directory?'FolderOpen':mark?.bookmark?'Bookmark':mark?'Highlighter':'FileText',18))
    if(mark && !mark.bookmark) glyph.dataset.color=mark.color
    const text=el('span')
    const label=mark?.note || mark?.quote || nameOf(path)
    text.append(el('strong',label),el('small',mark?nameOf(path)+'　·　'+(mark.note?mark.quote:mark.bookmark?'书签':'高亮'):folder))
    main.append(glyph,text)
    const notice=!directory && !mark && actions.changes(path)
    if(notice) main.append(el('small',notice,'home-updates'))
    const rate=percent(place)
    if(!mark && !directory && rate) {
      const progress=el('span',rate+'%','home-progress')
      progress.style.setProperty('--rate',rate+'%')
      main.append(progress)
    }
    const when=mark?mark.updated:place?.updated
    if(when) main.append(el('time',dateLabel(when)))
    line.append(main)
    if(!mark) {
      if(!directory) {
        const added=actions.later().includes(path)
        const later=control(added?'Check':'ClockPlus',added?'移出稍后阅读':'加入稍后阅读',()=>actions.toggleLater(path),16)
        later.className='home-later'
        later.ariaPressed=String(added)
        line.append(later)
      }
      const active=actions.stars().some(s=>s.path===path)
      const star=control('Star',active?'取消收藏':'收藏',()=>actions.star(path,directory),16)
      star.ariaPressed=String(active)
      star.className='home-star'
      line.append(star)
      if(shelf==='recent')line.append(control('X','从最近记录移除',async()=>{await actions.remove(path);refresh()},15))
    }
    return line
  }
  function refresh() {
    if(home.hidden) return
    const data:Record<Shelf,Entry[]>={
      recent:actions.recent().map(path=>({path})),
      later:actions.later().map(path=>({path})),
      stars:actions.stars(),notes:actions.marks().map(mark=>({path:mark.path,mark}))
    }
    const last=home.querySelector(':focus') as HTMLElement|null
    const line=last?.closest('.home-row')
    const index=line?[...list.children].indexOf(line):-1
    const column=line && last?[...line.children].indexOf(last):0
    const places=savedPlaces()
    hero(places)
    for(const [key,b] of sections) {
      b.ariaPressed=String(shelf===key)
      b.replaceChildren(labels[key])
      if(data[key].length) b.append(el('span',String(data[key].length)))
    }
    const entries=data[shelf]
    const content=document.createDocumentFragment()
    if(!entries.length) {
      const blank=el('div','','home-blank')
      const messages:Record<Shelf,[Icon,string,string]>={
        recent:['History','阅读记录会出现在这里','在左侧打开一个文件夹，或先读读快速入门。'],
        later:['ClockPlus','留给下次阅读','在最近列表点时钟图标，或阅读时按 ⇧⌘L 加入。'],
        stars:['Star','收藏常读的文档和文件夹','点文档标题或文件夹旁的星标，即可收藏。'],
        notes:['BookMarked','把喜欢的段落留下来','选中文字即可高亮或写批注，按 ⌘D 可添加书签。']
      }
      const [glyph,heading,hint]=messages[shelf]
      blank.append(icon(glyph,26),el('strong',heading),el('span',hint))
      if(shelf==='recent') blank.append(button('BookOpen','阅读快速入门',()=>actions.command('guide')))
      content.append(blank)
    } else {
      const folders=fileFolders(entries.map(entry=>entry.path))
      for(const entry of entries.slice(0,limit)) {
        const folder=folders.get(entry.path)??parent(entry.path)
        content.append(row(entry,folder,places[entry.path]))
      }
      if(shelf==='notes') {
        const all=button('ListFilter','筛选或导出批注',()=>actions.command('notes'))
        all.className='home-all'
        content.prepend(all)
      }
      if(entries.length>limit) {
        const more=el('button','显示更多','home-more')
        more.onclick=()=>{limit+=24;refresh()}
        content.append(more)
      }
    }
    list.replaceChildren(content)
    if(index>=0) {
      const item=list.children[Math.min(index,list.children.length-1)]
      const target=item?.children[column]||item?.querySelector('button')||sections.get(shelf)
      if(target instanceof HTMLElement) target.focus({preventScroll:true})
    }
  }
  function hide() {
    localStorage.removeItem('moyue.home')
    if(home.hidden) return
    home.hidden=true
    window.reader.showHome(false)
    homeButton.ariaPressed='false'
    document.body.classList.remove('at-home')
    for(const node of reader.children) if(node!==home && node instanceof HTMLElement) node.inert=false
    list.replaceChildren()
    cover.replaceChildren()
  }
  function show() {
    document.body.classList.add('at-home')
    for(const node of reader.children) if(node!==home && node instanceof HTMLElement) node.inert=true
    home.hidden=false
    homeButton.ariaPressed='true'
    const now=new Date()
    today.textContent=now.toLocaleDateString('zh-CN',{month:'long',day:'numeric'})+'　'+now.toLocaleDateString('zh-CN',{weekday:'long'})
    back.hidden=!actions.canReturn()
    localStorage.setItem('moyue.home','1')
    window.reader.showHome(true)
    if(!cover.style.backgroundImage) void import('./mountains.webp?inline').then(({default:art})=>{
      cover.style.backgroundImage='url("'+art+'")'
    })
    scroll.scrollTop=0
    shelf='recent'
    limit=24
    refresh()
    home.focus({preventScroll:true})
    reveal(sheet,[{opacity:.5,translate:'0 5px'},{opacity:1,translate:'none'}],220)
  }
  return {show,refresh,hide,visible:()=>!home.hidden}
}
