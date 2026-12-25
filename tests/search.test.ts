import { test, after } from 'node:test'
import { join } from 'node:path'
import { mkdtemp,writeFile,mkdir,realpath,symlink,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { score,search } from '../native/search'
import {summary} from '../native/search-summary'

const temp=await realpath(await mkdtemp(join(tmpdir(),'moyue-search-')))
after(()=>rm(temp,{recursive:true,force:true}))
const root=join(temp,'root'),sub=join(root,'sub')
await mkdir(sub,{recursive:true})
const file=join(sub,'湖畔清晨.MD')
await writeFile(file,'# 清晨\n\n湖面 薄雾 薄雾\n\n再次看到薄雾')
for(const dir of ['.git','photos.photoslibrary']) {
  await mkdir(join(root,dir))
  await writeFile(join(root,dir,'skip.md'),'薄雾')
}
await writeFile(join(root,'skip.txt'),'薄雾')
await writeFile(join(temp,'outside.md'),'薄雾')
await symlink(join(temp,'outside.md'),join(root,'symbol.md'))

test('search filters bundles, hidden directories, symbolic links and non-Markdown and deduplicates overlapping roots',async()=>{
  assert.deepEqual(await search([root,sub],[file],'',false,()=>false),[{path:file,rank:0}])
})
test('ordered fuzzy, composition forms, prefix ranking, unrelated name rejected',()=>{
  assert.ok(score('湖畔清晨.MD','湖晨')>score('湖畔清晨.MD','清晨'))
  assert.equal(score('湖畔清晨.MD','清晨湖'),Infinity)
  assert.equal(score('Cafe\u0301.md','Café'),0)
  assert.equal(score('TaIhu.MD','taihu'),0)
})
test('group occurrences by source line, preserve exact ordinal and stop obsolete scans',async()=>{
  const result=await search([root],[],'薄雾',true,()=>false)
  assert.deepEqual(result.map(r=>'nth' in r?r.nth:undefined),[0,2])
  assert.deepEqual(await search([root],[],'薄雾',true,()=>true),[])
})
test('summary omits front matter, remote URLs and markup',()=>{
  assert.deepEqual(summary('---\ntitle: Test\n---\n# 山水\n\n![图片](https://example.org)\n\n读**万卷**[书](pages.md)'),{title:'山水',snippet:'读万卷书'})
})
