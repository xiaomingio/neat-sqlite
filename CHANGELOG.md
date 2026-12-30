# Changelog

## 0.2.1

- Include plugin icon (`assets/icon.png`) in Orca plugin manifest and release bundle.
- Add unified `deploy`, `deploy:vscode`, and `deploy:orca` release scripts.

## 0.2.0

- Add zero-native-dependency Orca plugin support powered by in-memory `sql.js` WebAssembly (`build/orca/`), with persistent preferences via `orca.storage` (`storage:own`).
- Unify table headers (preserving two-line type and `PK` metadata), automatic initial column fitting, inline sort button, top-bar `+ Add record` button, compact bottom bar with inline pagination, `⋮` column/row menus, `#` quick actions menu, full-viewport column drag preview, and three row-density modes across VS Code and Orca.
- Add resizable cell editor/viewer dialogs (including read-only double-click/`F2` inspection) with automatic & switchable syntax highlighting (JSON, SQL, HTML/XML, Markdown, YAML) and SQLite `Create SQL` highlighting.
- Redesign floating find/replace bar with whole-word matching, auto-locate on type, inline `<mark>` text highlighting, and active-match pulse.
- Unify Lucide line icons, `neat-` CSS prefixing, strict TypeScript `TranslationKey` Simplified Chinese translations, Marketplace overview pages, and automated coverage/i18n/CSS guardrails.

## 0.1.1

- Build and verify native SQLite packages for Windows, macOS, and Linux on x64 and ARM64.
- Preserve native query errors and cancellation across platforms by awaiting statement finalization.
- Automate release packaging and Marketplace publishing with GitHub Actions.

## 0.1.0

- Initial public release for macOS on Apple Silicon.
- Browse tables and views with pagination, multi-column sorting, column filters, and exact SQLite values.
- Stage edits, inserts, deletes, CSV imports, and replacements across tables, then save them in one transaction.
- Query committed data with SQL completion, query history, saved queries, and CSV exports.
- Inspect and change table structure, follow foreign keys, and create consistent database snapshots.
- Follow a step-by-step Quick guide with highlighted controls. Skipping shows how to reopen it from the ? button.
- Support light and dark themes and English and Simplified Chinese interfaces.
