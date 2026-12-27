# Welcome to Moyue

A quiet place to read and write Markdown on your Mac.

![A boat on a mountain lake](mountains.webp)

> The boat is a single brushstroke. The rest is sky and water.

## Your first document

- **Open a file.** Press <kbd>⌘</kbd> <kbd>O</kbd> or drop a Markdown file into the window. Click a heading in the outline on the right to jump to that section. Drag either divider to resize a panel, or double-click to reset its width.
- **Open a folder.** Press <kbd>⌥</kbd> <kbd>⌘</kbd> <kbd>O</kbd>. Use the arrow keys to browse and press Space for a quick look. Closing a folder removes it from the sidebar and leaves your files on disk.
- **Organize files.** Drag files within a folder to change their order. Right-click to edit, rename, or move a file to the Trash. Moyue follows open files and folders when you rename them in place in Finder.
- **Close a tab.** Press <kbd>⌘</kbd> <kbd>W</kbd>. Closing the last tab takes you home.
- **Start writing.** Press <kbd>⌘</kbd> <kbd>N</kbd> to create a document or <kbd>⌘</kbd> <kbd>E</kbd> to edit the open file. Type a name at the top and press Return to start writing. Moyue adds `.md` when you save. To start in a specific folder, hover over it and click the new document button.
- **Save your work.** Press <kbd>⌘</kbd> <kbd>S</kbd> to save. Choose **Back to Reading** when you finish. Moyue asks whether to save only if you have unsaved text changes.
- **Make it yours.** Open **Aa** to change the typeface, line spacing, reading width, or theme. Change the interface language, reading speed, and PDF paper size in **Settings**.

## Find your place

Press **⌘K** while reading to search file names. Try two words, such as `meeting notes`. Press **⇧⌘K** to search the text of your files. Choose *All Terms* to match words anywhere in the same file. Hold **⌥** when opening a result to compare it with the current page.

Select a passage to see its word count. Highlight it or write a note. Press **⌘D** to add a bookmark. Open **Highlights & Notes** to filter, revisit, or export your selections as Markdown. Annotations stay separate from the original document.

Use **⇧⌘L** to save a document for later. **⇧⌘H** takes you home to Recents, Read Later, Favorites, and Recent Notes.

> [!TIP]
> Press **⇧⌘F** to hide the surrounding controls while reading. Press **Esc** to bring them back.

## A few Markdown examples

Press Return once for a line break in preview and reading view. Leave a blank line to start a new paragraph.

You can use **bold**, *italics*, ~~strikethrough~~, and inline code like `README.md`. Follow a [link within this document](#keyboard-shortcuts) or explore the [CommonMark guide](https://commonmark.org/help/).

- [x] Read a chapter
- [x] Mark a favorite paragraph
- [ ] Bring a question to the book club

### Tables

| Reading list | Pages | Status |
| :--- | ---: | :--- |
| Field notes | 12 | Read |
| A walk by the river | 26 | In progress |
| The night sky | 18 | Saved for later |

### Code

Move the pointer over a code block to see its controls. Copying preserves the original indentation and punctuation.

```javascript
const books = ['Field notes', 'The night sky']

for (const title of books) {
  console.log(title)
}
```

### Equations

When $|r| < 1$, the geometric series converges.

$$
\sum_{n=0}^{\infty} ar^n = \frac{a}{1-r}
$$

### Diagrams

```mermaid
flowchart LR
  A[Open a file] --> B[Read]
  B --> C[Take notes]
  C --> D[Export]
```

## Local files and privacy

Moyue keeps a plain-text recovery draft on this Mac while you have unsaved edits. Save regularly. If the file changes in another app, use **Save As** to keep both versions.

Images on the web load only when you request them. Local translation requires Ollama. Online translation sends the selected text to MyMemory when you choose **Send & Translate**. Use local translation for private documents.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Open a file or folder | ⌘ O or ⌥ ⌘ O |
| Create a document | ⌘ N |
| Switch between reading and editing | ⌘ E |
| Save or Save As | ⌘ S or ⇧ ⌘ S |
| Bold, italic, or insert a link while editing | ⌘ B, ⌘ I, or ⌘ K |
| Heading or paragraph | ⌘ 1–6 or ⌥ ⌘ 0 |
| Toggle a task | ⌘ Return |
| Find or replace while editing | ⌘ F or ⌥ ⌘ F |
| Next or previous match | ⌘ G or ⇧ ⌘ G |
| Quick Open or Find in Files while reading | ⌘ K or ⇧ ⌘ K |
| Compare documents or toggle the editing preview | ⌥ ⌘ S |
| Bookmark or open Highlights & Notes | ⌘ D or ⇧ ⌘ M |
| Close or reopen a tab | ⌘ W or ⇧ ⌘ T |
| Toggle Source View | ⌘ / |
| Change text size or reset | ⌘ +, ⌘ −, or ⌘ 0 |
| Reading Style | ⌘ T |
| Export PDF or print | ⇧ ⌘ E or ⌘ P |
| Settings | ⌘ , |

[Back to the top ↑](#welcome-to-moyue)
