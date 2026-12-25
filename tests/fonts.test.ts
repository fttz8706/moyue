import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fontList,resolveFont} from '../src/fonts'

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
