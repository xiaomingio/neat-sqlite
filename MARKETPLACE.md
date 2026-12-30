<img src="assets/icon.png" width="96" height="96" alt="Neat SQLite logo">

# Neat SQLite - Database Editor

English | [简体中文](MARKETPLACE.zh-CN.md)

Browse, query, and edit local SQLite databases inside **VS Code** and **Orca**. Work with related tables in a compact spreadsheet, run SQL with typed results, and import or export CSV.

Available for **VS Code** (Windows, macOS, and Linux on x64 and ARM64) and **Orca** (powered by `sql.js` WebAssembly with zero native dependencies).

![Browse and edit SQLite tables](assets/screenshots/workbench.png)

## Key features

- **Spreadsheet browsing**: Open tables and read-only views page by page with automatic column-width fitting, two-row headers (name, SQLite type, and `PK` badge), pinning, reordering, and hiding.
- **Multi-column sorting & filters**: Click the sort button next to a column name (Shift+Click for multi-column sort), or build Text, RE2 Regex, Values, Number, Empty, Not empty, or Custom WHERE filters with a live SQL preview.
- **Staged transaction edits**: Stage cell edits, inserts, deletes, CSV imports, and text replacements across tables, then save them together in one transaction with **Ctrl/Cmd+S**.
- **Floating Find & Replace**: Press **Ctrl/Cmd+F** (Find) or **Ctrl/Cmd+R** (Replace) to search across the whole table or exact selection with **Aa** (Match case), **ab** (Match whole word), and **.\*** (RE2 regex).
- **Row density & stats**: Switch between **Comfortable**, **Compact**, and **Ultra** in the toolbar. Select rows, columns, or cells to see sum, average, minimum, and maximum in the status bar.
- **SQL Query workspace**: Run SQL with syntax highlighting, table/column completion, cancellation, query history, saved queries, exact 64-bit integer results, and CSV export.
- **Schema & maintenance**: Create tables, add/rename/drop columns, manage indexes and views, check integrity and foreign keys, and run `VACUUM`.
- **CSV & snapshots**: Import CSV with column mapping, types, NULL markers, and defaults. Export filtered tables or SQL results as CSV, and save consistent database snapshots.
- **Themes & languages**: Follows VS Code light or dark theme (or choose one), with English and Simplified Chinese interfaces.

## SQL and CSV

![SQL query workspace](assets/screenshots/sql-query.png)

Run one selected or current statement in the **SQL Query** tab with **Ctrl/Cmd+Enter**. Results preserve SQLite types and exact 64-bit integers. Export displayed results directly to CSV without rerunning the query.

CSV import supports files up to 8 MiB and 10,000 records, staging imported rows until you save with **Ctrl/Cmd+S**.

## Safety notes

- Display layout (sorting, column order, width, pinning, and hidden columns) never modifies the database file.
- Pending edits stay staged when switching tables and commit together in a single transaction on **Ctrl/Cmd+S**.
- Views, virtual tables, generated columns, and BLOB values are read-only. SQLCipher and remote files are unsupported.

## Getting started

- **VS Code**: Install **Neat SQLite - Database Editor**, then open any `.sqlite`, `.sqlite3`, `.db`, or `.db3` file, or run **Neat SQLite: Open Database**.
- **Orca**: Build with `npm run build:orca` and load `build/orca/` as a plugin to open local SQLite files in Orca's custom editor.

[Report an issue](https://github.com/xiaomingio/neat-sqlite/issues)

## License

The source code is licensed under [AGPL-3.0-only](LICENSE). The Neat SQLite name and logo are not included in the code license.
