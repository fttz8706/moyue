# Moyue

English · [简体中文](README.md)

Moyue is a local Markdown reader and editor for macOS. Open a folder of notes, compare two essays, annotate a passage, or edit a file in place. Your Markdown stays in the folders you choose.

## Install on a Mac

Choose **About This Mac** from the Apple menu. On a Mac with Apple silicon, use `Moyue-2.5.0-arm64.zip`. On an Intel Mac, use `Moyue-2.5.0-x64.zip`. The app declares macOS 12 as its minimum version.

Unzip the archive and drag the app to Applications. It may appear as **Moyue** or **墨阅** in Finder. Both names refer to the same app. To use it by default, select a Markdown file in Finder, press **⌘I**, and choose Moyue under **Open with**.

This personal build has an ad hoc signature and has not been notarized by Apple. macOS may block it. Review [Apple’s guidance on opening downloaded apps](https://support.apple.com/en-us/102445) before deciding whether to proceed. If the file is reported as damaged or harmful, stop and verify the download or build from source.

## Choose your language

Press **⌘,** and find **Language / 语言** under **General**. Choose **English**, **简体中文**, or **Use System Setting**.

- **Switch Now** reloads the window. If you have unsaved edits, Moyue asks what to do first. Canceling a save or encountering a conflict keeps your draft open.
- **Next Launch** lets you finish your work in the current language. You can change your mind in Settings.
- A fresh installation uses the first supported language in your Mac’s preferences, falling back to English. Finder, Quick Look, and system dialogs can follow different settings.

Upgrading from a Chinese version keeps Simplified Chinese, A4, and your saved reading style. For English text, try **Aa → Layout → Auto**. Existing bookmarks, highlights, tabs, and drafts use the same local profile in both languages.

## Read and organize

Press **⌘O** to open a document, or **⌥⌘O** to open folders. The folder tree lists Markdown files without their extensions. Use the arrow keys to browse, Space to preview, and Return to open. Closing a folder removes it from the sidebar and leaves the files on disk.

- Drag files within a folder to set a **Manual Order**. Right-click a file to edit, rename, or move it to the Trash. Hover over a folder or focus it with the keyboard to see its actions.
- Rename an open file or folder in place in Finder and Moyue updates the tabs and reading history.
- Use the **Outline** button to hide or show the headings on the right. Drag either divider to resize a panel and double-click to reset its width.
- Press **⌘W** to close a tab. Closing the last tab takes you home.

| Action | Shortcut |
| --- | --- |
| Home | ⇧⌘H |
| Quick Open while reading | ⌘K |
| Find in Files | ⇧⌘K |
| Open a second document alongside the first | ⌥⌘S |
| Add or remove the current file from Read Later | ⇧⌘L |
| Add a bookmark | ⌘D |
| Highlights & Notes | ⇧⌘M |
| Reopen a closed tab | ⇧⌘T |
| Toggle focus mode | ⇧⌘F |

**Aa** controls the font, theme, text size, spacing, and width. Auto layout considers each document separately, even in a side-by-side comparison. Short or mixed passages can be ambiguous. Choose English or Chinese to override the suggestion. The English layout starts at 17 px with 1.6 line spacing and a measure of 66ch. Code stays monospaced.

Select text to see the word count for that passage. Click the count for characters and estimated reading time. Contractions such as `don’t` and compounds such as `well-known` each count as one word. Headings, link labels, and footnotes count toward the total. Code, math, link destinations, and document metadata are excluded. Reading time combines an adjustable English rate of 240 words per minute with 350 Chinese characters per minute, then rounds up once. Selections containing incomplete Markdown and very long generated lines may give approximate counts.

## Find and replace

- **⌘K** finds file names while reading. Try `meeting notes` to find `meeting-notes.md`, `meeting_notes.md`, or `meetingNotes.md`.
- **⌘F** looks for visible text while reading and searches the Markdown source while editing. Use **⌘G** and **⇧⌘G** to move between hits. **⌥⌘F** opens Replace in the editor.
- **Match Case** keeps `Run` and `run` separate. **Whole Words** skips `running`, `run_id`, and `run-on` when you search for `run`. Straight and curly apostrophes remain distinct. **Replace All** can be undone in one step.
- **⇧⌘K** searches Markdown source across files. Choose **Exact Phrase** for consecutive words or **All Terms** for terms anywhere in the same file. Pick a folder to narrow the scope. Moyue switches to source view when hidden markup would lead you to the wrong hit.

## Write and save

Press **⌘N** for a new document or **⌘E** to edit the current one. Use the toolbar for headings, emphasis, lists, tables, images, links, and code. In the editor, **⌘K** inserts a link. Use **Split** to see your work as you type. In windows narrower than 900 px, switch between **Edit** and **Preview**. Long documents may require a manual preview refresh.

Name a new document at the top of the editor and press Return to start writing. Moyue adds `.md` automatically. If you leave the name blank, Moyue suggests one from the first heading. To save in a specific folder, start with the new document button beside that folder.

Press Return once for a line break or leave a blank line to start a new paragraph. Preview, reading view, and Finder Quick Look preserve line breaks in ordinary text.

**⌘S** saves your changes. **⇧⌘S** creates a new UTF-8 file and continues editing the copy. Choose an unused name. If the original changes on disk, use **Save As** to keep both versions.

Click **Back to Reading** or press **⌘E**. Moyue asks whether to save if you changed the text. If you only named a new document or undid all edits, you go straight back to reading.

Files can be up to 12 MiB. Moyue supports `.md`, `.markdown`, `.mdown`, `.mkd`, `.mkdn`, `.mdwn`, and `.mdtxt`. You can open plain text files separately for reading.

## Export and privacy

**PDF Paper Size** offers Auto, US Letter, and A4. Auto uses a recognized printer preference when available, then falls back to the Mac’s region. The system print dialog controls printing. PDF, HTML, and image exports omit private annotations. To share selected notes, filter them in **Highlights & Notes** and export a separate Markdown file.

- The default data directory is `~/Library/Application Support/墨阅/`. Highlights and notes contain excerpts. Unsaved edits are kept in one local plain-text recovery file, `editing-draft.json`. Recovery is best effort. Save frequently and keep independent backups.
- Local images resolve within the document’s folder and its subfolders. Loading remote images requires an explicit action. Translation runs only when you request it. Local translation uses Ollama. Online translation sends the selected text to MyMemory.
- macOS Look Up and system spell checking are available for testing in unpackaged Mac development builds only. Their native panels and correction behavior still need verification on a Mac.

## Build and test

Use Node.js 22.12 or later, npm, and the Xcode Command Line Tools. The first dependency installation and packaging run need network access for Electron.

```sh
npm ci
npm start
```

`npm test` builds the app and runs the standard unit, desktop, editor, bilingual, and Quick Look checks. After a build, use `npm run test:english` for the bilingual scenarios, `npm run test:large` for large files, or `npm run test:mac-language` for the development-only text service checks on a Mac. Desktop tests use temporary profiles and the system clipboard. Some tests deliberately terminate a test process to exercise recovery.

```sh
npm run package
python3 tests/package.py --compare-dist
(cd release && shasum -a 256 -c SHA256SUMS)
```

The two archives are written to `release/`. To build only one, pass `-- arm64` or `-- x64` to `npm run package`. The [verification notes](TESTING.md) list the checks that still need a Mac.
