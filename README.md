<img src="assets/icon.png" width="96" height="96" alt="Neat SQLite logo">

# Neat SQLite

English | [简体中文](README.zh-CN.md)

Browse, query, and edit local SQLite databases inside VS Code and Orca. Work with related tables in a compact spreadsheet, run SQL with typed results, and import or export CSV.

[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=xiaomingio.neat-sqlite) · [Report an issue](https://github.com/xiaomingio/neat-sqlite/issues)

Available for **VS Code** (Windows, macOS, and Linux on x64 and ARM64; VS Code installs the native package for your platform automatically) and **Orca** (powered by `sql.js` WebAssembly with zero native dependencies).

![Browse and edit SQLite tables](assets/screenshots/workbench.png)

## Features

- Browse tables and read-only views page by page with automatic column-width fitting on open, column filters, and multi-column sorting.
- Sort by several columns at once. Columns added first take priority; click the lightweight sort button next to a column name to toggle ascending/descending (Shift+Click for multi-column sort), or use the sort panel to reverse, reorder, preview the generated `ORDER BY`, and reset all sorting.
- Build Text, Regular expression, Values, Number, Empty, Not empty, or Custom WHERE filters with a live SQL preview; conditions on different columns combine with AND.
- Select rows, columns, or disjoint cells. Copy and paste require a complete rectangle. The status bar shows the sum, average, minimum, and maximum of selected numbers.
- Stage value changes, inserts, deletes, CSV imports, and text replacements across tables, then save them in one transaction with Ctrl/Cmd+S.
- Find with Ctrl/Cmd+F or replace with Ctrl/Cmd+R in a unified floating panel that stays open while you keep working in the grid or SQL editor. Toggle **Aa** (Match case), **ab** (Match whole word), and **.\*** (RE2 regex); typing automatically locates the first match, with inline `<mark>` text highlighting and an active-match pulse. Replace matches one at a time, skipping any you want to keep, or replace all.
- Switch between three row densities (**Comfortable**, **Compact**, and **Ultra**) in the toolbar; the choice is persisted automatically in both VS Code and Orca.
- Fill selections, fill down, duplicate records, and edit complete records with multiline text and JSON. Follow foreign keys to related records.
- Run SQL with syntax highlighting, table/column completion, cancellation, query history, saved queries, and CSV result export.
- Create tables, add, rename, or drop columns, manage indexes and views, and run immediate SQL writes.
- Check database integrity and foreign keys, inspect database size, and reclaim free space with VACUUM.
- Keep 64-bit integers exact and distinguish NULL from empty text.
- Inspect columns, keys, indexes, foreign keys, and SQL definitions.
- Import CSV with column mapping, explicit types, NULL markers, and defaults. Export the current filtered table or SQL results as CSV; create consistent database snapshots.
- Follow the VS Code light or dark theme, or choose one; English or Simplified Chinese interface.

## Working with the table

- Each table automatically fits column widths to its visible content when opened. Drag a column edge to resize manually, or double-click the edge to re-fit that column.
- Column headers use a two-row layout showing the column name on top and its SQLite type (plus `PK` badge for primary keys) below. CSS-first flexible wrapping keeps the column name readable as a column narrows, gracefully giving priority to the text over secondary controls.
- A lightweight sort button sits directly after the column name (click to toggle ascending/descending, Shift+Click to add to multi-column sort). The pinned `⋮` menu provides the full action set: sorting, multi-column sort, filtering, pinning, auto-fitting, moving display order left/right, selecting the entire column, hiding, and schema changes. Active sort and filter controls stay highlighted.
- Drag a column header (≥5 px) to reorder columns visually, or click to select the entire column.
- Click the `#` corner header for table-wide quick actions: auto-fit all columns, unpin all columns, show all hidden columns, and select all rows on the current page.
- Row numbers are centered in the `#` column; hovering a row reveals a compact `⋮` row action menu (also available via right-click, Context Menu, or Shift+F10).
- The toolbar includes a segmented three-tier row density switch (**Comfortable**, **Compact**, **Ultra**) shared by VS Code and Orca, with the choice persisted across sessions.
- The toolbar shows a tip for the control under the pointer or with keyboard focus.
- Navigate with arrow keys, Home/End, Ctrl/Cmd+Home/End, and Page Up/Down; arrows continue onto the adjacent page. Press Enter or F2 to edit.
- Use the footer to move between pages, choose rows per page, or jump to a page. Sorting and filtering apply to the complete query before pagination.
- Multiline text appears on one grid line with `↵` at line breaks, including SQL results. Editing, copying, saving, and exporting preserve the original text.

**Display layout never changes the database.** Sorting, column order, width, pinning, and hidden columns only affect the editor view. Dragging a column does not reorder columns in the database file: SQLite can change column order only by rebuilding the table, which risks constraints, triggers, views, and programs that rely on column positions.

The row menu (hover `⋮`, right-click, or Shift+F10 on a row number) offers Add record, Copy, Copy with headers, Edit record, Duplicate selected records, and Delete selected records. Right-clicking a fully selected row keeps the complete selected rows; otherwise, it selects that row. Add record is also available in the Data menu.

## Find and replace

Shortcuts and Edit menu actions open a unified floating, non-modal Find & Replace bar at the top right of the editor. You can keep selecting cells or editing SQL while it is open; a new selection updates the **Selection** scope. The bar moves to the bottom when it would cover a located match. It follows the active tab, and Escape or the close button closes it. In **SQL Query**, Find and Replace edit the SQL source text; query results stay read-only. Replacing SQL text edits the draft and executes no SQL. Choose **Whole query** or **Selection** (the text selected when search opened), and use the editor’s Undo to revert replacements. In **Data**, press Ctrl/Cmd+F to open table search, or Ctrl/Cmd+R to open it with Replace expanded. Search all columns or choose one, and toggle **Aa** (Match case, Alt+C), **ab** (Match whole word, Alt+W), or **.\*** (regular expression, Alt+R) beside the search field. Typing automatically searches and locates the first match; press Enter to step to the next match and Shift+Enter to the previous one. Matching text is highlighted inline with `<mark>`, and the active match briefly pulses so it is easy to spot.

**Whole table** searches every page, includes pending edits, and ignores the current table filters. **Selection** uses the exact cells selected on the loaded page when search opens, including disconnected selections. Select cells before opening search; expired or changed selections require reselection. Whole table is the initial scope; an explicit scope choice can be remembered.

Regular expressions (**.\***) are off initially. Enable it for RE2 expressions and use `$1`, `$2`, and subsequent numbered groups in replacements. Unsupported or invalid expressions show an error. With regular expressions off, replacement text such as `$1` stays literal. Find searches text and numeric display values, including generated fields, while keeping exact integers; NULL and BLOB values are excluded. Replace changes editable text cells only, previews the result, and stages changes until Ctrl/Cmd+S. **Replace** (Ctrl/Cmd+Shift+1, or Enter in the replacement field) replaces only the current match and moves to the next one; **Next match** skips a match without changing it; **Replace all** replaces every previewed match. Changed search settings or matching data require a fresh preview. Open a match or use Previous/Next to locate its cell; **Restore view** restores the original filters, sorting, and page.

## SQL and CSV

![SQL query workspace](assets/screenshots/sql-query.png)

The SQL Query tab runs one selected or current SQL statement with Ctrl/Cmd+Enter. SELECT, WITH, and VALUES read committed database data; save pending table edits to include them. Results preserve SQLite types and exact 64-bit integers. Read queries have a five-second budget, an 8 MiB result budget, and a configurable limit of up to 10,000 rows. A reached result limit is reported explicitly. **Export displayed results as CSV** exports the exact rows shown, including when a result limit was reached; it does not rerun the query.

Column menus offer add, rename, and drop dialogs with a SQL preview. **Execute** applies the statement; opening the dialog or editing its fields does not change the database. SQLite handles these operations with native ALTER TABLE. Dropping a column rewrites table content internally and can fail when schema objects depend on the column.

SQL writes and structure changes commit immediately in a transaction and require all pending table edits to be saved or discarded. They cannot be undone in the table editor. Use a database snapshot before experimenting with structure changes.

Foreign-key navigation uses SQLite’s comparison rules to locate a committed parent record and then shows its pending edits. Save newly inserted parent records or new referenced key values before following them. A parent pending deletion cannot be opened.

CSV import requires a header row and supports files of up to 8 MiB and 10,000 records. Map source columns to fields, choose storage types, and specify whether empty fields mean empty text, NULL, or an omitted default. A NULL token can distinguish NULL from empty text. Imports remain pending until Ctrl/Cmd+S; database constraints are checked when saving.

## Saving and safety

Edits remain pending when switching tables. Ctrl/Cmd+S commits them together. Constraint failures and external changes stop the save and preserve pending edits. Undo and Redo cover changes since the last save or revert. Views, virtual tables, generated columns, and BLOB values are read-only. SQLCipher and remote files are unsupported.

**Save Database Snapshot** copies the committed database using SQLite's backup API; pending edits remain in the editor. **Save As** writes a database copy including pending edits. CSV export uses the selected table and current query; NULL and empty text both export as empty CSV fields.

Regular expressions use budgeted RE2 matching in the backend after SQLite applies native conditions and ordering, before page slicing. Other filter modes execute in SQLite. Custom filters accept a restricted WHERE expression; use the SQL Query tab for complete SQL statements. Value enumeration covers the full column and pending edits, with explicit limits.

## Install

- **VS Code**: Install **Neat SQLite - Database Editor** from the VS Code Extensions view, or build a platform-specific VSIX with `npm run package:vscode`, then choose **Extensions → Install from VSIX…**. Open a `.sqlite`, `.sqlite3`, `.db`, or `.db3` file, or run **Neat SQLite: Open Database**.
- **Orca**: Build the zero-native-dependency WASM bundle with `npm run build:orca` and load the `build/orca/` directory as a plugin (`orca plugin dev load ./build/orca` or install it in Orca). Open any `.sqlite`, `.sqlite3`, `.db`, or `.db3` file directly in Orca's custom editor.

## Known Limitations (Orca)

As of **Orca 1.4.326 (Plugin API 1.10)**:

- **In-memory WASM & file size**: Orca runs `sql.js` (WebAssembly) in memory and transfers full database bytes on load/save, so very large SQLite databases are limited by Orca's host document size cap and frame memory. Use the VS Code extension (native `sqlite3`) for large databases.
- **No `-wal` / `-shm` sidecar access**: Without filesystem path access, Orca cannot read sibling `-wal` / `-shm` files; uncommitted WAL writes from external processes are not visible until checkpointed.
- **Synchronous SQL execution**: Heavy SQL statements run synchronously inside the frame's WASM thread and cannot be force-interrupted at 5 seconds like native connections in VS Code.

## Development

Use Node.js 22 or newer and npm:

```sh
npm install
npm run typecheck
npm test
npm run build
npm run build:vscode
npm run build:orca
npm run package:vscode
```

`npm run build:vscode` builds the VS Code extension bundle into `build/vscode/`, and `npm run build:orca` builds the Orca sandboxed UI bundle with `sql.js` WebAssembly into `build/orca/`. `npm run package:vscode` writes the VSIX to `release/` for the current platform and architecture; the VS Code package's native SQLite binary requires a matching target platform. `examples/` includes sample SQLite databases, SQL queries, and CSV import files; see the [sample guide](examples/README.md).

## License

The source code is licensed under [AGPL-3.0-only](LICENSE).

The Neat SQLite name and logo are not included in the code license. Use your own name and logo for derivative products and acknowledge the project.
