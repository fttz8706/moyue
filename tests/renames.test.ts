import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, writeFile, link, rename, symlink, rm, realpath, mkdir } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { relocated } from '../native/paths'
import { RenameTracker } from '../native/renames'

test('folder changes respect path boundaries',()=>{
  const move=relocated('/a/b','/a/c')
  assert.equal(move('/a/b'),'/a/c')
  assert.equal(move('/a/b/d/e.md'),'/a/c/d/e.md')
  assert.equal(move('/a/bb/d.md'),'/a/bb/d.md')
})

test('only follow matching siblings, ignoring links, unrelated files and atomic replacements',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'moyue-rename-')))
  const file=join(root,'a.md'),folder=join(root,'folder')
  const target=join(root,'new.md'),next=join(root,'new')
  const events:string[][]=[]
  const tracker=new RenameTracker((a,b)=>events.push([a,b]))
  t.after(async()=>{tracker.track(new Set());await rm(root,{recursive:true,force:true})})
  await mkdir(folder)
  await writeFile(file,'first')
  await writeFile(target,'second')
  tracker.track(new Set([file,folder]))
  await pause(100)
  await rename(target,file)
  await pause(250)
  assert.deepEqual(events,[])
  await rename(file,target)
  await rename(folder,next)
  for(let i=0;i<50 && events.length<2;i++) await pause(50)
  assert.deepEqual(events.sort(),[[file,target],[folder,next]].sort())
  tracker.track(new Set([target]))
  await pause(100)
  await link(target,file)
  await rename(target,join(root,'third.md'))
  await symlink(file,target)
  await pause(300)
  assert.equal(events.length,2)
})
