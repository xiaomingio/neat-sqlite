<img src="assets/icon.png" width="96" height="96" alt="Neat SQLite logo">

# Neat SQLite - Database Editor

[English](MARKETPLACE.md) | 简体中文

在 **VS Code** 和 **Orca** 中浏览、查询和编辑本地 SQLite 数据库。通过紧凑的表格处理关联数据，执行自定义 SQL，并导入或导出 CSV。

同时支持 **VS Code**（Windows、macOS 和 Linux 的 x64 与 ARM64 架构）和 **Orca**（基于 `sql.js` WebAssembly，零原生依赖）。

![数据表浏览与编辑](assets/screenshots/workbench.png)

## 核心功能

- **表格浏览**：打开表和只读视图自动适应列宽，支持两行表头（字段名、类型、`PK` 标记）、分页浏览、固定列、拖动排序和隐藏列。
- **多列排序与筛选**：点击列名旁的排序按钮（Shift+单击累加多列排序），或构建文本、RE2 正则、值、数字、空、非空和自定义 WHERE 筛选条件并实时预览 SQL。
- **事务暂存编辑**：跨表暂存单元格修改、新增、删除、CSV 导入和文本替换，按 **Ctrl/Cmd+S** 通过一个事务统一保存。
- **浮动查找替换**：按 **Ctrl/Cmd+F**（查找）或 **Ctrl/Cmd+R**（替换），支持全表或精确选区，以及 **Aa**（区分大小写）、**ab**（全字匹配）、**.\***（RE2 正则表达式）。
- **行密度与统计**：工具栏支持切换 **Comfortable**、**Compact**、**Ultra** 三档行密度；状态栏显示所选数值的求和、平均值、最小值和最大值。
- **SQL 查询工作区**：支持语法高亮、表名/字段补全、取消执行、查询历史、常用查询、64 位整数精度和结果 CSV 导出。
- **结构与维护**：创建表、添加/重命名/删除字段、管理索引和视图、检查完整性与外键，并支持 `VACUUM`。
- **CSV 与快照**：支持字段映射、类型、NULL 标记和默认值的 CSV 导入；支持导出当前筛选表或 SQL 结果为 CSV，以及创建一致的数据库快照。
- **主题与语言**：跟随 VS Code 浅色/深色主题（也可手动切换），支持中英文界面。

## SQL 与 CSV

![SQL 查询](assets/screenshots/sql-query.png)

在 **SQL 查询** 标签中按 **Ctrl/Cmd+Enter** 执行选中 SQL 或当前语句，结果保留 SQLite 类型与 64 位整数精度，并可直接导出屏幕上已显示的结果为 CSV。

CSV 导入支持最大 8 MiB、10,000 条记录，导入结果暂存至 **Ctrl/Cmd+S** 时提交。

## 安全说明

- 显示布局（排序、列顺序、列宽、固定列、隐藏列）不会修改数据库文件。
- 切换数据表会保留待保存修改，按 **Ctrl/Cmd+S** 在单个事务中统一提交。
- 视图、虚拟表、生成列和 BLOB 值只读；暂不支持 SQLCipher 加密数据库和远程文件。

## 开始使用

- **VS Code**：安装 **Neat SQLite - Database Editor** 后，打开 `.sqlite`、`.sqlite3`、`.db` 或 `.db3` 文件，或运行 **Neat SQLite: Open Database**。
- **Orca**：运行 `npm run build:orca` 构建后加载 `build/orca/` 目录作为插件，即可在 Orca 自定义编辑器中打开本地 SQLite 文件。

[问题反馈](https://github.com/xiaomingio/neat-sqlite/issues)

## 许可证

源代码采用 [AGPL-3.0-only](LICENSE) 开源。Neat SQLite 的名称和 Logo 不随代码授权。
