import { FileDiff, FilePlus2, House, Eye, ArrowRight, ArrowDown, ArrowUpDown, ClockPlus, ListFilter, ListRestart, CalendarDays, ArchiveRestore,
  Star, Bookmark, BookmarkPlus, Highlighter, Languages, StickyNote, Columns2, Pin, PinOff, FolderPlus, ArrowUpRight, FileSearch, ImageDown, Globe, Pencil, Trash2, ListOrdered, WrapText, Palette, Link2, ArrowLeftRight, CornerDownLeft, NotebookPen, PanelRightClose,PanelLeftClose,CopyX,ListX, BookText, AppWindow, createElement, PanelLeft, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Search, Maximize,
  Minimize, Ellipsis, Share, FileText, Folder, FolderOpen, History, ChevronsDownUp, ChevronsUpDown, Settings2,
  ArrowUp, BookOpen, Clock3, CodeXml, X, Copy, Check, Printer, FileDown, RefreshCw, Sun, Moon, Monitor,
  Settings, NotebookText, Lightbulb, CircleAlert, Info, TriangleAlert, ImageOff,
  CloudDownload, Plus, Minus, BookMarked, CaseSensitive,
  ZoomIn, ZoomOut, FolderSearch, Volume2, Pause, Play, Square } from 'lucide'

const icons = {FileDiff,Star, Bookmark, BookmarkPlus, Highlighter, Languages, StickyNote, Columns2, Pin, PinOff, FolderPlus, ArrowUpRight, FileSearch, ImageDown, Globe, Pencil, Trash2, ListOrdered, WrapText, Palette, Link2, ArrowLeftRight, CornerDownLeft, NotebookPen, PanelRightClose,PanelLeftClose,CopyX,ListX, BookText, AppWindow,PanelLeft,ChevronLeft,ChevronRight,ChevronDown,ChevronUp,Search,Maximize,Minimize,Ellipsis,
  Share, FileText,Folder,FolderOpen,History,ChevronsDownUp,ChevronsUpDown,Settings2,ArrowUp,BookOpen,Clock3,
  CodeXml,X,Copy,Check,Printer,FileDown,RefreshCw,Sun,Moon,Monitor,Settings,NotebookText,
  Lightbulb,CircleAlert,Info,TriangleAlert,ImageOff,CloudDownload,Plus,Minus,
  BookMarked,CaseSensitive,ZoomIn,ZoomOut,FolderSearch,House,Eye,ArrowRight,ArrowDown,ArrowUpDown,
  ClockPlus,ListFilter,ListRestart,CalendarDays,ArchiveRestore,FilePlus2,Volume2,Pause,Play,Square}
export type Icon = keyof typeof icons
const originals=new Map<string,SVGElement>()
export function icon(name: Icon, size=18) {
  const key=name+':'+size
  let svg=originals.get(key)
  if (!svg) {
    svg=createElement(icons[name], {width:size,height:size,'stroke-width':1.8,'aria-hidden':'true'})
    originals.set(key,svg)
  }
  return svg.cloneNode(true) as SVGElement
}
export function mountIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach(el => {
    el.replaceWith(icon(el.dataset.icon as Icon,Number(el.dataset.size)||18))
  })
}
