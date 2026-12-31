export const markdownExtensions = ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdwn', 'mdtxt']
export function markdownStem(name:string) {
  const dot=name.lastIndexOf('.')
  return dot>0 && markdownExtensions.includes(name.slice(dot+1).toLowerCase()) ? name.slice(0,dot) : name
}
export const readingHistoryLimit=20
export const extensions = [...markdownExtensions,'txt']
export type Hit = {path:string,snippet?:string,nth?:number,term?:string}
export type SearchOptions = {scope?:string,allWords?:boolean}
export type FolderSort = 'manual'|'name'|'size'|'modified'
export type FolderCounts = {counts:[string,number][],partial:boolean}
export type Command = 'quick' | 'global' | 'star' | 'stars' | 'notes' | 'bookmark' | 'split' | 'closeTab' |
  'new' | 'edit' | 'save' | 'saveAs' | 'replace' | 'closeWindow' | 'quit' | 'undo' | 'redo' |
  'home' | 'later' | 'reopen' | 'readAloud' | 'backup' | 'diff' |
  'export' | 'html' | 'png' | 'share' | 'editor' | 'VSCode' | 'Cursor' | 'Typora' | 'TextEdit' |
  'open' | 'folder' | 'recent' | 'guide' | 'reload' | 'find' | 'next' | 'prev' | 'source' |
  'settings' | 'appearance' | 'back' | 'forward' | 'sidebar' | 'focus' | 'print' | 'pdf' |
  'larger' | 'smaller' | 'resetSize' | 'reveal' | 'copyPath' | 'copyText' | 'top'
export type Action = {renamed:string,next:string,recent:string[]} | {command: Command} | {path: string} | {changed: string} | {referenceChanged:string} | {folderChanged:string,structure:boolean}
export type OpenRequest = {kind:'picker' | 'guide' | 'folder'} | {kind:'path'|'link', path:string}
export interface DocumentData {
  path: string
  name: string
  text: string
  encoding: string
  modified: number
  truncated?:boolean
}
export interface FolderEntry {path:string, name:string, directory:boolean, size?:number, modified?:number}
export type DirectoryResult = {entries:FolderEntry[]} | {error:string}
export type CardResult={saved:true}|{saved:false,error?:string}
export type OpenResult = {folders:string[]} | {file: DocumentData, recent: string[]} | {error: string} | null
export type EditRequest = {kind:'new',folder?:string} | {kind:'edit',path:string} | {kind:'recover'}
export type EditFile = {
  path:string, name:string, folder:string, encoding:string, bom:boolean,
  ending:'LF'|'CRLF'|'CR', mixed:boolean
}
export type EditStart = EditFile & {
  id:string, text:string, cursor:number, draftName?:string, recovered:boolean, conflict:boolean
}
export type EditError = {error:string, conflict?:boolean}
export type ExitMode = 'closeWindow'|'quit'
export interface ReaderBridge {
  beginEdit(request:EditRequest):Promise<EditStart|EditError|null>
  editChanged(id:string):Promise<boolean>
  editDirty(id:string,dirty:boolean):void
  editDraft(id:string,text:string|null,cursor:number,draftName?:string):Promise<string>
  saveEdit(id:string,text:string,copy:boolean,draftName?:string):Promise<EditFile|EditError|null>
  editImage(id:string):Promise<{src:string,alt:string}|EditError|null>
  endEdit(id:string,exit?:ExitMode,keepDraft?:boolean):Promise<string>
  fonts():Promise<string[]>
  search(query:string,body:boolean,paths:string[],options?:SearchOptions):Promise<Hit[]>
  cancelSearch():void
  clearSearch():void
  excerpt(path:string,link:boolean):Promise<{name:string,title:string,snippet:string}|null>
  peek(path:string,link?:boolean,base?:string):Promise<DocumentData|null>
  readComparison():Promise<DocumentData|{error:string}|null>
  openReference(path:string,link?:string):Promise<DocumentData|{error:string}|null>
  closeReference():void
  quickLook(path:string):Promise<DocumentData|null>
  saveSession(paths:string[],open:string[]):void
  editor(app:string):Promise<boolean>
  share():void
  exportPage(format:'png'|'html',html:string):Promise<string>
  exportCard(png:Uint8Array):Promise<CardResult>
  exportNotes(markdown:string):Promise<string>
  saveBackup(json:string):Promise<{saved:true}|{error:string}|null>
  readBackup():Promise<{name:string,json:string}|{error:string}|null>
  translate(text:string,lang:'zh'|'en',local:boolean):Promise<string>
  start(restore:boolean): Promise<{path:string|null,explicit:boolean,recent:string[],recovery?:boolean}>
  closeDocument():void
  showHome(shown:boolean):void
  mounted():void
  roots():Promise<string[]>
  changeFile(path:string,name:string|null):Promise<{path:string,recent:string[]}|{error:string}>
  listFolder(path:string,details?:boolean):Promise<DirectoryResult>
  folderCounts(enabled:boolean):Promise<FolderCounts|null>
  closeFolder(path:string):void
  watchVisible(paths:string[]):void
  open(request: OpenRequest): Promise<OpenResult>
  drop(file: File): Promise<OpenResult>
  remove(path?: string): Promise<string[]>
  image(path: string, src: string): Promise<Uint8Array | null>
  external(url: string): Promise<boolean>
  write(value: string): Promise<boolean>
  reveal(): void
  output(pdf: boolean): Promise<string>
  onAction(fn: (event: Action) => void): void
}
declare global { interface Window { reader: ReaderBridge } }
