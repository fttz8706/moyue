import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, writeFile, link, rename, symlink, rm, realpath, mkdir } from 'node:fs/promises'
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
  const watched=new Set([file,folder])
  const observed=Promise.withResolvers<void>()
  const tracker=new RenameTracker((a,b)=>{
    events.push([a,b])
    // The main process follows the new names as soon as it receives them.
    watched.delete(a)
    watched.add(b)
    tracker.track(watched)
    if(events.length===2) observed.resolve()
  })
  t.after(async()=>{tracker.track(new Set());await rm(root,{recursive:true,force:true})})
  await mkdir(folder)
  await writeFile(file,'first')
  await writeFile(target,'second')
  tracker.track(watched)
  await tracker.refresh()
  await rename(target,file)
  await Promise.all([tracker.refresh(),tracker.refresh()])
  assert.deepEqual(events,[])
  await rename(file,target)
  await rename(folder,next)
  // Only the directory watcher can deliver these two events. Keep the
  // event loop alive (the watcher is unref'd) and bound a missing signal.
  const timeout=setTimeout(()=>observed.reject(new Error('Missing rename events: '+JSON.stringify(events))),30000)
  try {await observed.promise} finally {clearTimeout(timeout)}
  await tracker.refresh()
  assert.deepEqual(events.sort(),[[file,target],[folder,next]].sort())
  tracker.track(new Set([target]))
  await tracker.refresh()
  await link(target,file)
  await rename(target,join(root,'third.md'))
  await symlink(file,target)
  await tracker.refresh()
  assert.equal(events.length,2)
})

test('overlapping focus and directory checks report one move and respect untracking',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'moyue-focus-')))
  const file=join(root,'draft.md'),next=join(root,'renamed.md')
  const events:string[][]=[]
  const tracker=new RenameTracker((a,b)=>{
    events.push([a,b])
    tracker.track(new Set([b]))
  })
  t.after(async()=>{tracker.track(new Set());await rm(root,{recursive:true,force:true})})
  await writeFile(file,'original')
  tracker.track(new Set([file]))
  await tracker.refresh()
  await rename(file,next)
  await Promise.all([tracker.refresh(),tracker.refresh(),tracker.refresh()])
  assert.deepEqual(events,[[file,next]])
  await rename(next,file)
  const pending=tracker.refresh()
  tracker.track(new Set())
  await pending
  assert.deepEqual(events,[[file,next]])
})

test('only a named update at a tracked path requests a document recheck',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'moyue-updates-')))
  const file=join(root,'原文.md'),other=join(root,'对照.md'),temp=join(root,'draft.tmp')
  await writeFile(file,'first')
  await writeFile(other,'reference')
  const hints:string[]=[],moves:string[][]=[]
  const observed=Promise.withResolvers<void>()
  const tracker=new RenameTracker((a,b)=>moves.push([a,b]),path=>{
    hints.push(path)
    if(path===file) observed.resolve()
  })
  t.after(async()=>{tracker.track(new Set());await rm(root,{recursive:true,force:true})})
  tracker.track(new Set([file,other]))
  await tracker.refresh()
  assert.deepEqual(hints,[])
  await writeFile(temp,'second')
  await rename(temp,file)
  const timeout=setTimeout(()=>observed.reject(new Error('Missing document hint')),30000)
  try {await observed.promise} finally {clearTimeout(timeout)}
  await tracker.refresh()
  assert.deepEqual([...new Set(hints)],[file])
  assert.deepEqual(moves,[])
  await rename(file,temp+'.md')
  await tracker.refresh()
  assert.deepEqual(moves,[[file,temp+'.md']])
  tracker.track(new Set())
  const count=hints.length
  await writeFile(other,'changed after untracking')
  await tracker.refresh()
  assert.equal(hints.length,count)
})
