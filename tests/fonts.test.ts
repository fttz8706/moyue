import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fontList,resolveFont,readingLayout,readingStyles,customize} from '../src/fonts'

test('existing reading preferences, defaults and missing local font fallback',()=>{
  assert.equal(resolveFont('sans').family,'var(--sans)')
  assert.equal(resolveFont('serif').family,'var(--serif)')
  assert.equal(resolveFont(null).id,'sans')
  assert.equal(resolveFont('local:Unknown Face').family,'"Unknown Face", var(--sans)')
  assert.deepEqual(fontList([])[0].map(f=>f.id),['sans','serif','mono'])
})
test('use installed families once, put familiar faces first and retain Chinese display names',()=>{
  const [common,other]=fontList(['Sample 12','Songti SC','Georgia','Kaiti SC','Georgia','Sample 2','PingFang SC'])
  assert.deepEqual(common.slice(3).map(f=>f.name),['苹方','宋体','楷体','Georgia'])
  assert.deepEqual(other.map(f=>f.name),['Sample 2','Sample 12'])
  assert.equal(resolveFont('local:Kaiti SC').name,'楷体')
  assert.equal(resolveFont('local:华文仿宋').name,'华文仿宋')
})
test('invalid and malformed preferences cannot create style rules in exported HTML',()=>{
  for(const name of ['','   ','abc;url(example)','"a','{}','</style>','a\n','a\\']) {
    assert.equal(resolveFont('local:'+name).id,'sans')
    assert.equal(fontList([name])[1].length,0)
  }
})
test('presets keep the original custom typography through upgrades, trial changes and reloads',()=>{
  const custom={font:'local:Unknown Face',size:21,spacing:1.6,width:660}
  assert.deepEqual(readingLayout(custom),custom)
  const settings={...custom,preset:'technical',theme:'paper'}
  assert.deepEqual(readingLayout(settings),readingStyles.technical)
  settings.preset='article'
  assert.deepEqual(readingLayout(JSON.parse(JSON.stringify(settings))),readingStyles.article)
  for(const preset of ['report','article','technical']) {
    settings.preset=preset
    const layout=readingLayout(settings)
    assert.ok(['sans','serif'].includes(layout.font))
    assert.ok([1.6,1.9,2.2].includes(layout.spacing))
    assert.ok([660,720,800,980].includes(layout.width))
    assert.ok(layout.size>=13 && layout.size<=28)
  }
  for(const preset of ['custom','unknown','__proto__']) {
    settings.preset=preset
    assert.equal(readingLayout(settings),settings)
    assert.deepEqual(settings,{...custom,preset,theme:'paper'})
  }
})
test('manual adjustments start with all four displayed values and never edit the shared preset',()=>{
  const saved={font:'local:Kaiti SC',size:19,spacing:1.6,width:660,preset:'article',theme:'dark'}
  const article={...readingStyles.article}
  customize(saved,{font:article.font})
  assert.equal(saved.preset,'article')
  customize(saved,{size:article.size+1})
  assert.deepEqual(saved,{...article,size:article.size+1,preset:'custom',theme:'dark'})
  assert.deepEqual(readingStyles.article,article)
})
