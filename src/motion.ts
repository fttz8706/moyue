const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const settle = 'cubic-bezier(.2,.82,.2,1)'
export function reveal(el:Element, keyframes:Keyframe[], duration=240) {
  if (!reduced.matches) return el.animate(keyframes,{duration,easing:settle})
}

// Keep the ripple out of the control itself, so it cannot change a label or affect layout.
export function initMotion() {
  document.addEventListener('pointerdown',e => {
    if (e.button !== 0 || reduced.matches) return
    const btn = (e.target as Element).closest('button')
    if (!btn || btn.disabled) return
    const rect = btn.getBoundingClientRect()
    const x = e.clientX-rect.left
    const y = e.clientY-rect.top
    const radius = Math.hypot(Math.max(x,rect.width-x),Math.max(y,rect.height-y))
    const ink = document.createElement('span')
    ink.className = 'ink-response'
    ink.ariaHidden = 'true'
    // Dialogs live in the top layer. Viewport offsets inside a blurred dialog can
    // extend its scroll area, so draw the feedback in its own coordinate system.
    const dialog=btn.closest('dialog')
    const frame=dialog?.getBoundingClientRect()
    const left=dialog && frame ? (rect.x-frame.x)*dialog.offsetWidth/frame.width + dialog.scrollLeft-dialog.clientLeft : rect.x
    const top=dialog && frame ? (rect.y-frame.y)*dialog.offsetHeight/frame.height + dialog.scrollTop-dialog.clientTop : rect.y
    Object.assign(ink.style,{position:dialog?'absolute':'fixed',left:left+'px',top:top+'px',
      width:btn.offsetWidth+'px',height:btn.offsetHeight+'px',borderRadius:getComputedStyle(btn).borderRadius})
    const circle = document.createElement('span')
    Object.assign(circle.style,{left:x-radius+'px',top:y-radius+'px',width:radius*2+'px',height:radius*2+'px'})
    ink.append(circle)
    ;(dialog ?? document.body).append(ink)
    const action = circle.animate([
      {transform:'scale(.04)',opacity:.18},
      {opacity:.1,offset:.35},
      {transform:'scale(1)',opacity:0}
    ],{duration:380,easing:'cubic-bezier(.18,.62,.26,1)'})
    action.onfinish = () => ink.remove()
    action.oncancel = () => ink.remove()
  })
  reduced.onchange = () => {
    // Keep scroll-linked positioning, such as table headers, in sync with the reader.
    if (reduced.matches) for(const animation of document.getAnimations())
      if(animation.timeline===document.timeline) animation.cancel()
  }
}

// Animate geometry after the layout has settled, without reflowing the text on every frame.
export function relayout(article:HTMLElement, change:()=>void) {
  const before = article.getBoundingClientRect()
  const main = article.parentElement!
  const ratio = main.scrollTop / Math.max(1,main.scrollHeight-main.clientHeight)
  const sidebar = document.querySelector('aside')!
  const hidden = !sidebar.offsetWidth
  change()
  const after = article.getBoundingClientRect()
  if (before.width !== after.width) main.scrollTop = ratio * (main.scrollHeight-main.clientHeight)
  if (hidden && sidebar.offsetWidth) reveal(sidebar,[{opacity:.15,transform:'translateX(-36px)'},{opacity:1,transform:'none'}],280)
  reveal(article,[{transform:'translateX('+(before.x-after.x)+'px)'},{transform:'none'}],265)
}

// Avoid promoting a many-screen document to a composited animation layer.
export function enterPage(article:HTMLElement) {
  const main=article.parentElement!
  if(main.nextElementSibling?.classList.contains('page-fade')) main.nextElementSibling.remove()
  if(reduced.matches) return
  if(main.scrollHeight<=main.clientHeight*8) {
    reveal(article,[{opacity:.48,translate:'0 5px'},{opacity:1,translate:'none'}],215)
    return
  }
  const shade=document.createElement('div')
  shade.className='page-fade'
  shade.ariaHidden='true'
  Object.assign(shade.style,{opacity:'0',position:'absolute',inset:main.offsetTop+'px 0 0',pointerEvents:'none',background:'var(--paper)'})
  main.after(shade)
  const animation=shade.animate([{opacity:.38},{opacity:0}],{duration:175,easing:settle})
  animation.onfinish=animation.oncancel=()=>shade.remove()
}
