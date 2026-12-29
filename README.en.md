# Writing Desk (dsh-writing-desk)

English | [简体中文](./README.md)

An academic-writing plugin for DSH that brings Zotero references and annotations, research notes, outlines, drafts, and AI assistance into one desktop workspace. Open it from **Writing Desk** in the DSH sidebar.

The workflow has four steps: **① Materials → ② Outline → ③ Sections → ④ Manuscript**. The top-bar **Overview** shows project progress and check results at any time. Project data is stored locally in a data folder you choose (selected during first-run setup; existing users keep the legacy default `~/.dsh/writing-desk`; you can move or switch it under Settings → Data & backup, or pin it with the `WRITING_DESK_DATA_DIR` environment variable; each project is stored as a folder with a readable project name) and works alongside your local Zotero data.

## Feature overview

- **① Materials**: brings together Zotero references and reading annotations, your own notes, and AI conversations in one place. You can import Zotero child notes, convert local Word / Markdown / TXT / PDF / images into notes, or convert annotations to notes with one click.
- **② Outline**: multi-level table of contents plus a continuous planning editor. Notes, annotations, and conversations are embedded as inline links, and you can insert citation markers. The **Sections** menu can import a Markdown outline or a complete Word / Markdown manuscript.
- **③ Sections**: a ProseMirror rich-text editor for drafting, with citations, annotation references, footnotes, cross-references, figures, tables, and KaTeX formulas; find-and-replace within a section and across the whole book (`⌃⌥F`); and live citation checks in the footer.
- **④ Manuscript**: assembles the outline into a continuous manuscript view. The right-hand **Footnotes / References** tabs deduplicate references and let you jump to each in-text occurrence; the project **Overview → Checks** tab aggregates citation checks, style checks, and text health checks.
- **AI Assistant** (`⌥⌘A`): a three-column workspace under the shared top bar. It reads only three types of context: selected source notes from the right panel, the current writing text (can be disabled), and web search (off by default). It first receives a source catalog index, then calls read-only tools to read originals on demand; citations are numbered and can be traced back to the source. You can build a local vector index manually in project settings for semantic recall.
- **AI Writing**: notes, plans, sections, and body selections share a **choose an action → preview → apply → undo** flow, supporting preset actions with an extra instruction or a custom instruction; a snapshot is created automatically before applying, and the model never edits the manuscript directly.
- **Versions & export**: autosave; `⇧⌘S` creates a version snapshot; word-level and line-level diffs; partial restore by paragraph or chapter. Export Markdown / DOCX (real Word footnotes, GB/T 7714-2015 and APA 7, native Word OMML formulas, and an approximate Word layout preview). Externally edited exports can be re-imported block by block via **Import external changes**.
- **Data safety**: trash, revision history, automatic local rolling backups, full encrypted backup archives, and Git / GitHub private-repository cloud backups with one-step restore on a new machine.
- **Writing experience**: writing statistics and a home-page writing log (one-year heatmap), focus mode (`⌘\`), eight paper colors and dark mode, Chinese and English UI, and consistent rubber-band scrolling across the app.

## Requirements

- **DSH desktop**: compatible with 0.2.0-rc.2+ / 0.2.1-rc.2+ / 0.2.2-rc.1+ / 0.3.0-rc.2+ (verified on 0.3.0-rc.3).
- **Node.js**: 22.19+ or 24+.
- **Zotero** (recommended): local Zotero running with the `zotero-mcp-plugin` installed (default `http://127.0.0.1:23120/mcp`). Without a connection you can still manage local projects, but cannot sync Zotero collections or generate citations.
- **Optional tools**: `poppler` (text extraction when converting local PDFs into notes), `git`, and the GitHub CLI `gh` (for GitHub cloud backup).

## Installation

The plugin directory is registered in `~/.dsh/profiles/desktop/package.json`, and the installed copy lives at `~/.dsh/profiles/desktop/node_modules/dsh-writing-desk`. After changing the source, quit DSH completely, sync the files, and reopen DSH:

```bash
rsync -a --delete --delete-excluded --exclude .git --exclude node_modules ./ ~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/
```

Data is stored in your chosen local data directory (legacy users default to `~/.dsh/writing-desk`; new users choose during first-run setup; change it under Settings → Data & backup). For Zotero connections, Git / GitHub cloud backup, the settings center, and appearance, see the [User Guide](./docs/使用说明.md) (currently in Chinese).

## Write without Zotero

When creating a project, choose **Don't bind Zotero yet**, then use **Import** on the Materials page to convert Word / Markdown / TXT / PDF / images directly into notes. See the [User Guide · Write without Zotero](./docs/使用说明.md) (currently in Chinese).

## Documentation

Full documentation is currently written in Chinese.

| Document | Contents |
| --- | --- |
| [docs/使用说明.md](./docs/使用说明.md) | Full feature guide, shortcuts, Zotero / Git / settings and appearance configuration |
| [docs/架构与实现现状.md](./docs/架构与实现现状.md) | Current architecture and implementation: navigation, four views, storage, Zotero sync, backup, AI, export |
| [docs/AI助手功能与设计.md](./docs/AI助手功能与设计.md) | AI Assistant source model, context boundaries, read-only tools, citations, and data interfaces |
| [docs/数据保存与安全方案.md](./docs/数据保存与安全方案.md) | Accident-prevention safeguards, backups, revision history, and Git cloud backup |
| [docs/Zotero数据交换方案.md](./docs/Zotero数据交换方案.md) | Data-ownership boundaries and sync model between Writing Desk and Zotero |
| [docs/富文本改造方案.md](./docs/富文本改造方案.md) | Rich-text schema, storage, and interaction specification |
| [docs/视觉规范.md](./docs/视觉规范.md) | Paper colors, typography, spacing, radii, icons, motion, and layering rules |
| [docs/开发与测试.md](./docs/开发与测试.md) | Build and test scripts, environment variables, and directory structure |
| [docs/README.md](./docs/README.md) | Documentation index, maintenance conventions, and archived docs |

Development guardrails, layering rules, and documentation-sync conventions are in [AGENTS.md](./AGENTS.md).

## Development

```bash
node scripts/build-client.mjs     # build the client (bundles src/shared + src/client + the editor bundle)
npm test                          # build and run all tests
```

Do not edit the generated `client.js` / `client.js.map` directly.

## License

This project is licensed under the [MIT License](./LICENSE). Issues and pull requests are welcome.
