import {t} from '../shared/i18n'
import {icon} from './icons'
import {el} from './ui'
import {commonFonts,fontList,resolveFont} from './fonts'

function availablePresets() {
  // When system enumeration is unavailable, test the common faces against two fallbacks.
  const ctx=document.createElement('canvas').getContext('2d')!
  const width=(font:string)=>{
    ctx.font='34px '+font
    return ctx.measureText('Moyue 123 iIlWw 山川风月').width
  }
  return commonFonts.map(([name])=>name).filter(name=>
    ['monospace','serif'].some(base=>width('"'+name+'", '+base)!==width(base)))
}

// Trying several typefaces in a row should not spawn a new system process each time.
let cached:ReturnType<typeof fontList>|undefined
let expires=0,loading:Promise<string[]>|undefined
function installed() {
  return loading??=window.reader.fonts().catch(()=>[]).finally(()=>{loading=undefined})
}

export function chooseFont(menu:HTMLElement,selected:string,done:(id?:string)=>void) {
  const title=el('div','','menu-title')
  const back=el('button',t('阅读样式'))
  back.prepend(icon('ChevronLeft',15))
  back.onclick=()=>done()
  title.append(back,el('strong',t('正文字体')))
  const field=el('div','','font-search')
  const input=el('input')
  input.type='search'
  input.placeholder=t('搜索本机字体')
  input.ariaLabel=input.placeholder
  input.autocomplete='off'
  field.append(icon('Search',15),input)
  const preview=el('div',t('山色入窗，月光如水。 Aa 123'),'font-sample')
  const list=el('div','','font-list')
  list.id='font-options'
  list.role='listbox'
  list.ariaLabel=t('字体')
  input.role='combobox'
  input.ariaExpanded='true'
  input.setAttribute('aria-controls',list.id)
  const pane=el('section','','font-picker')
  pane.append(title,field,preview,list)
  menu.replaceChildren(pane)
  input.focus()
  const recent=expires>Date.now()?cached:undefined
  let groups=recent??fontList([])
  let ready=!!recent
  let cursor=0
  let buttons:HTMLButtonElement[]=[]
  function point(index:number,scroll:boolean) {
    buttons[cursor]?.classList.remove('current')
    cursor=index
    const row=buttons[cursor]
    preview.style.fontFamily=resolveFont(row?.dataset.fontName || selected).family
    if(row) {
      row.classList.add('current')
      input.setAttribute('aria-activedescendant',row.id)
      if(scroll) row.scrollIntoView({block:'nearest'})
    } else input.removeAttribute('aria-activedescendant')
  }
  function update() {
    const key=input.value.trim().normalize('NFC').toLowerCase()
    const fragment=document.createDocumentFragment()
    buttons=[]
    for (const [i,group] of groups.entries()) {
      const matches=group.filter(f=>{
        const name=f.id.replace(/^local:/,'')
        const aliases=commonFonts.find(pair=>pair.includes(name))
        return [f.name,name,...aliases||[]].join(' ').normalize('NFC').toLowerCase().includes(key)
      })
      if(!matches.length) continue
      fragment.append(el('small',i?t('其他本机字体'):t('常用字体')))
      for (const {name,id,family} of matches) {
        const button=el('button')
        const index=buttons.length
        button.id='font-option-'+index
        button.dataset.fontName=id
        button.role='option'
        button.tabIndex=-1
        button.ariaSelected=String(id===selected)
        const label=el('span',name)
        label.style.fontFamily=family
        button.append(label)
        if(id.startsWith('local:') && id.slice(6)!==name) button.append(el('em',id.slice(6)))
        if(id===selected) button.append(icon('Check',15))
        button.onpointermove=()=>{if(cursor!==index) point(index,false)}
        button.onmousedown=e=>e.preventDefault()
        button.onclick=()=>done(id)
        fragment.append(button)
        buttons.push(button)
      }
    }
    if(!ready || !buttons.length) fragment.append(el('div',ready?t('未找到匹配的字体'):t('正在读取本机字体…'),'empty'))
    list.replaceChildren(fragment)
    list.scrollTop=0
    point(Math.max(0,buttons.findIndex(b=>b.ariaSelected==='true')),true)
  }
  input.oninput=update
  pane.onkeydown=e=>{
    if(e.isComposing) return
    if(e.key==='Escape') {
      e.stopPropagation()
      e.preventDefault()
      if(input.value) {input.value='';update()}
      else done()
    }
    if(e.target!==input || !buttons.length) return
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      e.preventDefault()
      e.stopPropagation()
      point((cursor+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length,true)
    }
    if(e.key==='Enter') {e.preventDefault();buttons[cursor]?.click()}
  }
  update()
  if(ready) return
  void installed().then(families=>{
    if(!pane.isConnected) return
    groups=fontList(families.length?families:availablePresets())
    if(families.length) {cached=groups;expires=Date.now()+30000}
    ready=true
    update()
  })
}
