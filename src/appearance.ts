import {resolveFont,readingLayout,customize,readingStyles} from './fonts'
import {chooseFont} from './font-picker'
import {mountIcons} from './icons'

export const defaults = {theme:'system', font:'sans', size:17, spacing:1.9, width:800, preset:'custom',
  paragraphFocus:false,map:true,previews:true,gestures:true,remember:true,rememberChanges:false, history:true,refresh:true, restore:true, sidebar:true}

export function readSettings():typeof defaults {
  try {
    const saved={...defaults,...JSON.parse(localStorage.getItem('settings') || '{}')}
    if(!Object.hasOwn(readingStyles,saved.preset)) saved.preset='custom'
    saved.font=resolveFont(saved.font).id
    return saved
  }
  catch {return {...defaults}}
}

export const hasPreferences=localStorage.getItem('settings')!==null
export const prefs = readSettings()
const root = document.documentElement
const system = matchMedia('(prefers-color-scheme: dark)')
export function style() {
  root.dataset.theme = prefs.theme === 'system' ? (system.matches?'dark':'light') : prefs.theme
  root.dataset.map=String(prefs.map)
  if(root.dataset.paragraphFocus!==String(prefs.paragraphFocus)) root.dataset.paragraphFocus=String(prefs.paragraphFocus)
  const layout=readingLayout(prefs)
  const font = resolveFont(layout.font)
  root.dataset.font = font.id
  root.style.setProperty('--font',font.family)
  root.style.setProperty('--size',layout.size+'px')
  root.style.setProperty('--leading',String(layout.spacing))
  root.style.setProperty('--measure',layout.width+'px')
  root.classList.toggle('collapsed',!prefs.sidebar)
  localStorage.setItem('settings',JSON.stringify(prefs))
}
system.onchange = style

export function changeSize(delta:number) {
  const size=delta ? Math.min(28,Math.max(13,readingLayout(prefs).size+delta)) : defaults.size
  customize(prefs,{size})
  style()
  return size
}

export function appearance(menu:HTMLElement,beforeLayout:()=>void=()=>{}) {
  menu.innerHTML = `
    <div class="menu-title">阅读样式<button id="reset">恢复默认</button></div>
    <div class="themes" role="group" aria-label="主题">
      <button data-theme-name="system"><i data-icon="Monitor"></i>自动</button>
      <button data-theme-name="light"><i data-icon="Sun"></i>明亮</button>
      <button data-theme-name="paper"><i data-icon="NotebookText"></i>暖纸</button>
      <button data-theme-name="dark"><i data-icon="Moon"></i>深色</button>
    </div>
    <div class="segments presets" role="group" aria-label="排版预设">
      <button data-preset="custom" title="回到上次手动设置的排版">自定义</button>
      <button data-preset="technical">技术文档</button>
      <button data-preset="article">长篇文章</button>
      <button data-preset="report">方案报告</button>
    </div>
    <div class="font-row" role="group" aria-label="字体">字体<span class="segments">
      <button data-font-name="sans">黑体</button><button data-font-name="serif">宋体</button>
      <button id="more-fonts" title="选择本机字体"><span>更多</span><i data-icon="ChevronDown" data-size="12"></i></button>
    </span></div>
    <div class="style-row" role="group" aria-label="字号">字号<span class="sizes"><button data-size-delta="-1" aria-label="缩小文字"><i data-icon="Minus" data-size="15"></i></button>
    <button data-size-delta="0" title="默认字号"></button><button data-size-delta="1" aria-label="放大文字"><i data-icon="Plus" data-size="15"></i></button></span></div>
    <div class="style-row" role="group" aria-label="行距">行距<span class="segments">
      <button data-space="1.6">紧凑</button><button data-space="1.9">适中</button><button data-space="2.2">宽松</button>
    </span></div>
    <div class="style-row" role="group" aria-label="页宽">页宽<span class="segments">
      <button data-width="660">窄</button><button data-width="720">适中</button><button data-width="800">标准</button><button data-width="980">宽</button>
    </span></div>
    <label class="focus-option">段落聚焦<input type="checkbox" id="paragraph-focus" role="switch"></label>`
  const focus=menu.querySelector<HTMLInputElement>('#paragraph-focus')!
  focus.onchange=()=>{prefs.paragraphFocus=focus.checked;style()}
  function refresh() {
    const layout=readingLayout(prefs)
    focus.checked=prefs.paragraphFocus
    menu.querySelector('[data-size-delta="0"]')!.textContent = layout.size+' px'
    const picker=menu.querySelector<HTMLButtonElement>('#more-fonts')!
    const local=!['sans','serif'].includes(layout.font)
    const title=local?resolveFont(layout.font).name:'更多'
    picker.ariaPressed=String(local)
    picker.querySelector('span')!.textContent=title
    picker.title=local?title+' · 更换字体':'选择本机字体'
    picker.onclick=()=>chooseFont(menu,layout.font,id=>{
      if(id) {beforeLayout();customize(prefs,{font:id});style()}
      appearance(menu,beforeLayout)
      mountIcons(menu)
      menu.querySelector<HTMLButtonElement>('#more-fonts')!.focus({preventScroll:true})
    })
    for (const btn of menu.querySelectorAll<HTMLButtonElement>('button:not(#more-fonts)')) {
      const {themeName,fontName,space,width,sizeDelta,preset} = btn.dataset
      if(width || space) btn.title=btn.ariaLabel=btn.textContent+'，'+(width?width+' 像素':'行高 '+space)
      if(sizeDelta==='0') btn.ariaLabel='当前字号 '+layout.size+' 像素，恢复默认字号'
      if (themeName || fontName || space || width || preset)
        btn.ariaPressed = String(themeName === prefs.theme || fontName === layout.font ||
          Number(space) === layout.spacing || Number(width) === layout.width || preset===prefs.preset)
      btn.disabled = sizeDelta === '1' && layout.size === 28 || sizeDelta === '-1' && layout.size === 13
      btn.onclick = () => {
        if(!themeName) beforeLayout()
        if (btn.id === 'reset') {
          const {size,font,spacing,width,theme,paragraphFocus,preset} = defaults
          Object.assign(prefs,{size,font,spacing,width,theme,paragraphFocus,preset})
        }
        if (themeName) prefs.theme = themeName
        if (preset) prefs.preset=preset
        if (fontName) customize(prefs,{font:fontName})
        if (space) customize(prefs,{spacing:Number(space)})
        if (width) customize(prefs,{width:Number(width)})
        if (sizeDelta) changeSize(Number(sizeDelta))
        else style()
        refresh()
      }
    }
  }
  refresh()
}
