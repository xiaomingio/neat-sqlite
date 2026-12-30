/*
Purpose: Own shared Find and Replace controls, exact search scopes and identity-based result navigation.
*/
import type { SearchHit, SearchResult, SearchScope, Table } from '../protocol';
import { SqlTextSearch, type SqlSearchOptions } from './SqlTextSearch';
import { HostClient } from './HostClient';
import { Locale, type TranslationKey } from './Locale';
import { button, element } from './Dialog';
import { setIcon } from './Icons';
export type SearchPreferences = { scope?: 'table' | 'selection'; matchCase?: boolean; wholeWord?: boolean; regex?: boolean; search?: string; replacement?: string };
export type SearchHighlight = { query: string; caseSensitive: boolean; wholeWord: boolean; regex: boolean };
export type SearchContext = { table?: Table; selection?: Extract<SearchScope, { type: 'selection' }>; selectionError?: string; sql?: SqlTextSearch };
/** Resolves to the on-screen rectangle of the located match, so the panel can move out of its way. */
export type LocateTarget = () => DOMRect | undefined;
export class SearchPanel {
  readonly root = element('dialog', 'editor-dialog neat-search-panel');
  private opener?: HTMLElement;
  private mode: 'find' | 'replace' = 'find';
  private context?: SearchContext;
  private readonly scopeRow = element('div', 'neat-search-scope-row');
  private readonly target = element('span', 'neat-search-target');
  private readonly toggleReplaceButton: HTMLButtonElement;
  private readonly term = element('input');
  private readonly replacement = element('input');
  private readonly scope = element('select');
  private readonly columns = element('select');
  private readonly matchCase: HTMLInputElement;
  private readonly wholeWord: HTMLInputElement;
  private readonly regex: HTMLInputElement;
  private readonly replaceRow = element('div', 'neat-search-row neat-replace-row');
  private readonly metaRow = element('div', 'neat-search-meta');
  private readonly note = element('p', 'neat-search-note');
  private readonly count = element('span', 'neat-search-count');
  private readonly error = element('p', 'neat-search-error');
  private readonly applyButton: HTMLButtonElement;
  private readonly replaceOneButton: HTMLButtonElement;
  private readonly previous: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly restoreButton: HTMLButtonElement;
  private result?: SearchResult;
  private validated = '';
  private selected = -1;
  private busy = false;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private searchSeq = 0;
  private message = '';
  constructor(private readonly host: HostClient, private readonly locale: Locale, private readonly preferences: SearchPreferences, private readonly persist: () => void, private readonly locate: (token: string, hit: SearchHit, pulse?: boolean) => Promise<LocateTarget | undefined>, private readonly refresh: () => Promise<void>, private readonly restore: () => Promise<void>, private readonly closed: () => void, private readonly onHighlightChange?: () => void) {
    // Non-modal, like the VS Code find widget: the grid and SQL editor stay usable while it is open.
    this.root.addEventListener('close', () => { clearTimeout(this.searchTimer); this.onHighlightChange?.(); const opener = this.opener; if (this.root.contains(document.activeElement) || document.activeElement === document.body) { if (opener?.isConnected) opener.focus({ preventScroll: true }); else this.closed(); } });
    this.count.setAttribute('role', 'status'); this.error.setAttribute('role', 'alert');
    this.term.type = 'search'; this.term.className = 'neat-search-input'; this.term.value = this.preferences.search ?? ''; this.term.placeholder = this.t('Find'); this.term.setAttribute('aria-label', this.t('Find text')); this.term.spellcheck = false;
    this.replacement.className = 'neat-search-input'; this.replacement.value = this.preferences.replacement ?? ''; this.replacement.placeholder = this.t('Replace'); this.replacement.setAttribute('aria-label', this.t('Replace with')); this.replacement.spellcheck = false;
    this.scope.setAttribute('aria-label', this.t('Search scope')); for (const value of ['table', 'selection']) { const option = element('option'); option.value = value; this.scope.append(option); }
    this.columns.setAttribute('aria-label', this.t('Search column'));
    // Extra compact top scope row (shown in table mode only).
    const filters = element('div', 'neat-search-filters'); filters.append(this.scope, this.columns);
    this.scopeRow.append(this.target, filters);
    // Main Find row matching neat-csv / neat-md.
    this.toggleReplaceButton = button('', () => this.setMode(this.mode === 'replace' ? 'find' : 'replace'), 'neat-search-toggle-replace');
    setIcon(this.toggleReplaceButton, 'chevronRight');
    this.toggleReplaceButton.setAttribute('aria-label', this.t('Toggle Replace'));
    this.toggleReplaceButton.title = this.t('Toggle Replace');
    this.toggleReplaceButton.setAttribute('aria-expanded', 'false');
    const findBox = element('div', 'neat-search-box');
    this.matchCase = this.toggle(findBox, 'Aa', 'Match case', 'Alt+C', this.preferences.matchCase ?? true);
    this.wholeWord = this.toggle(findBox, 'ab', 'Match whole word', 'Alt+W', this.preferences.wholeWord ?? false, 'neat-search-toggle-word', true);
    this.regex = this.toggle(findBox, '.*', 'Use regular expression', 'Alt+R', this.preferences.regex ?? false);
    findBox.prepend(this.term);
    this.previous = this.iconButton('arrowUp', 'Previous match', 'Shift+Enter', () => void this.move(-1));
    this.next = this.iconButton('arrowDown', 'Next match', 'Enter', () => void this.move(1)); this.next.title = this.t('Next match (Enter)');
    const close = button('', () => this.close(), 'neat-search-close'); setIcon(close, 'x'); close.setAttribute('aria-label', this.t('Close search')); close.title = this.t('Close (Esc)');
    const findRow = element('div', 'neat-search-row'); findRow.append(this.toggleReplaceButton, findBox, this.count, this.previous, this.next, close);
    // Collapsible Replace row matching neat-csv / neat-md.
    const spacer = element('span', 'neat-search-spacer');
    const replaceBox = element('div', 'neat-search-box'); replaceBox.append(this.replacement);
    this.replaceOneButton = button(this.t('Replace'), () => void this.replaceOne()); this.replaceOneButton.setAttribute('aria-label', this.t('Replace this match')); this.replaceOneButton.title = this.t('Replace this match and go to the next (Ctrl/Cmd+Shift+1)');
    this.applyButton = button(this.t('Replace all'), () => void this.apply()); this.applyButton.setAttribute('aria-label', this.t('Replace all matches'));
    this.replaceRow.append(spacer, replaceBox, this.replaceOneButton, this.applyButton);
    this.restoreButton = button(this.t('Restore view'), () => { void (this.context?.sql ? this.context.sql.restore() : this.restore()).then(() => { this.restoreButton.hidden = true; }, error => this.showError(error)); }, 'neat-search-restore'); this.restoreButton.title = this.t('Return to the view before searching'); this.restoreButton.hidden = true;
    this.metaRow.append(this.note, this.restoreButton);
    this.root.append(this.scopeRow, findRow, this.replaceRow, this.metaRow, this.error);
    this.term.oninput = () => { this.preferences.search = this.term.value; this.persist(); this.onHighlightChange?.(); this.scheduleSearch(120); };
    this.replacement.oninput = () => { this.preferences.replacement = this.replacement.value; this.persist(); if (this.mode === 'replace' && this.term.value) this.scheduleSearch(120); else this.invalidate(); };
    this.scope.onchange = () => { this.preferences.scope = this.scope.value as SearchPreferences['scope']; this.persist(); this.scheduleSearch(0); };
    this.regex.onchange = () => { this.preferences.regex = this.regex.checked; this.persist(); this.onHighlightChange?.(); this.scheduleSearch(0); };
    this.wholeWord.onchange = () => { this.preferences.wholeWord = this.wholeWord.checked; this.persist(); this.onHighlightChange?.(); this.scheduleSearch(0); };
    this.columns.onchange = () => this.scheduleSearch(0);
    this.matchCase.onchange = () => { this.preferences.matchCase = this.matchCase.checked; this.persist(); this.onHighlightChange?.(); this.scheduleSearch(0); };
    this.root.onkeydown = event => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key === 'f' || key === 'r')) { event.preventDefault(); event.stopPropagation(); this.setMode(key === 'f' ? 'find' : 'replace'); return; }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'Digit1') { event.preventDefault(); event.stopPropagation(); void this.replaceOne(); return; }
      if (event.altKey && (event.code === 'KeyC' || event.code === 'KeyW' || event.code === 'KeyR')) { event.preventDefault(); const control = event.code === 'KeyC' ? this.matchCase : event.code === 'KeyW' ? this.wholeWord : this.regex; control.checked = !control.checked; control.dispatchEvent(new Event('change')); return; }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(); return; }
      // Enter searches; once the results match the current fields it steps through them instead of searching again.
      if (event.key === 'Enter' && (event.target === this.term || event.target === this.replacement) && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); event.stopPropagation(); clearTimeout(this.searchTimer); if (event.target === this.replacement && !event.shiftKey && this.mode === 'replace' && this.validated && this.validated === this.signatureOrEmpty() && this.result?.samples.length) void this.replaceOne(); else if (this.validated && this.validated === this.signatureOrEmpty() && this.result?.samples.length) void this.move(event.shiftKey ? -1 : 1); else void this.search(); }
    };
    this.invalidate();
  }
  private t(text: TranslationKey, params?: Record<string, string | number>): string { return this.locale.t(text, params); }
  private tDynamic(text: string, params?: Record<string, string | number>): string { return this.locale.tDynamic(text, params); }
  /** A compact option toggle; the checkbox covers the glyph, so it stays the native, labelled control. */
  private toggle(parent: HTMLElement, glyph: string, label: TranslationKey, shortcut: string, checked: boolean, glyphClass = '', wholeWordSvg = false): HTMLInputElement {
    const root = element('label', 'neat-search-toggle'); const input = element('input'); input.type = 'checkbox'; input.checked = checked; input.setAttribute('aria-label', this.t(label)); root.title = `${this.t(label)} (${shortcut})`;
    const text = element('span', glyphClass); text.setAttribute('aria-hidden', 'true');
    if (wholeWordSvg) text.innerHTML = '<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><text x="8" y="10.5" text-anchor="middle" fill="currentColor" stroke="none" font-size="9.5" font-weight="500" font-family="inherit">ab</text><path d="M2.5 13v1.2h11V13" stroke-width="1.2" stroke-linecap="square"/></svg>';
    else text.textContent = glyph;
    root.append(input, text);
    // Keep keyboard focus inside the find/replace input when clicking option toggles.
    root.onmousedown = event => { if (document.activeElement === this.term || document.activeElement === this.replacement) event.preventDefault(); };
    parent.append(root); return input;
  }
  private iconButton(icon: 'arrowUp' | 'arrowDown', label: TranslationKey, shortcut: string, action: () => void): HTMLButtonElement {
    const control = button('', action, 'neat-search-nav'); setIcon(control, icon);
    control.setAttribute('aria-label', this.t(label)); control.title = `${this.t(label)} (${shortcut})`;
    // Keep keyboard focus inside the find/replace input when clicking nav arrows.
    control.onmousedown = event => { if (document.activeElement === this.term || document.activeElement === this.replacement) event.preventDefault(); };
    return control;
  }
  private get selectionAvailable(): boolean { return !!(this.context?.sql ? this.context.sql.selectionSize : this.context?.selection?.cells.length); }
  private get writable(): boolean { return !!(this.context?.sql || this.context?.table?.editable); }
  get open(): boolean { return this.root.open; }
  activeHighlight(): SearchHighlight | null {
    if (!this.open || this.context?.sql || !this.term.value) return null;
    return { query: this.term.value, caseSensitive: this.matchCase.checked, wholeWord: this.wholeWord.checked, regex: this.regex.checked };
  }
  show(mode: 'find' | 'replace', context: SearchContext): void {
    this.context = context; const sql = !!context.sql; this.applyContext();
    this.scopeRow.hidden = sql;
    this.scope.value = this.preferences.scope === 'selection' && (!sql || this.selectionAvailable) ? 'selection' : 'table';
    this.columns.hidden = sql;
    this.columns.replaceChildren(); const all = element('option', '', this.t('All columns')); all.value = ''; this.columns.append(all); for (const column of context.table?.columns ?? []) { const option = element('option', '', column.name); option.value = column.name; this.columns.append(option); }
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined; this.restoreButton.hidden = true; this.root.classList.remove('docked-bottom');
    if (!this.root.isConnected) document.body.append(this.root); if (!this.root.open) this.root.show(); this.setMode(mode); this.term.select(); this.onHighlightChange?.();
  }
  switchMode(mode: 'find' | 'replace'): void { this.setMode(mode); this.term.select(); }
  /** Selection changes made while search stays open update the Selection scope; Whole-table results stay valid. */
  updateSelection(context: Pick<SearchContext, 'selection' | 'selectionError'>): void {
    if (!this.open || this.context?.sql || !this.context?.table) return;
    this.context = { ...this.context, ...context }; this.applyContext(); if (this.scope.value === 'selection') this.scheduleSearch(0); else this.renderNote();
  }
  /** SQL editor edits and selections made while search stays open. */
  sqlChanged(change: 'doc' | 'selection'): void { if (!this.open || !this.context?.sql) return; this.applyContext(); if (change === 'doc' || this.scope.value === 'selection') this.scheduleSearch(120); else this.updateControls(); }
  private applyContext(): void {
    const context = this.context; if (!context) return; const sql = !!context.sql;
    this.root.setAttribute('aria-label', this.t(sql ? 'SQL text search' : 'Table search')); this.target.textContent = sql ? this.t('SQL text') : context.table?.name ?? ''; this.target.title = this.target.textContent;
    const [whole, selection] = [...this.scope.options] as [HTMLOptionElement, HTMLOptionElement];
    whole.textContent = this.t(sql ? 'Whole query' : 'Whole table'); selection.disabled = !this.selectionAvailable;
    selection.textContent = sql || !context.selection ? this.t('Selection') : this.t('Selection ({count})', { count: context.selection.cells.length.toLocaleString() });
    this.scope.title = sql ? '' : this.t('Whole table searches every page and ignores current filters.');
  }
  close(): void { clearTimeout(this.searchTimer); if (this.root.open) this.root.close(); this.onHighlightChange?.(); }
  private setMode(mode: 'find' | 'replace'): void {
    this.mode = mode; const expanded = mode === 'replace';
    this.replaceRow.hidden = !expanded;
    this.toggleReplaceButton.classList.toggle('expanded', expanded);
    this.toggleReplaceButton.setAttribute('aria-expanded', String(expanded));
    this.root.classList.toggle('replace-mode', expanded);
    this.invalidate();
    if (this.term.value && this.open) this.scheduleSearch(0);
    this.term.focus();
  }
  /** One short line, shown only when the current choices need it. */
  private renderNote(): void {
    const sql = !!this.context?.sql; const unavailable = this.scope.value === 'selection' && !this.selectionAvailable;
    this.note.classList.toggle('warning', unavailable || this.mode === 'replace' && !this.writable);
    if (this.message) { this.note.textContent = this.message; return; }
    if (unavailable) this.note.textContent = sql ? this.t('Select SQL text, or choose Whole query explicitly.') : this.context?.selectionError ?? this.t('Selection is unavailable. Select cells in Data, or choose Whole table explicitly.');
    else if (this.mode !== 'replace') this.note.textContent = '';
    else if (!this.writable) this.note.textContent = this.tDynamic(this.context?.table?.reason ?? 'The selected table is read-only.');
    else this.note.textContent = '';
  }
  private options(): SqlSearchOptions { return { scope: this.scope.value as 'table' | 'selection', search: this.term.value, replacement: this.mode === 'replace' ? this.replacement.value : undefined, matchCase: this.matchCase.checked, wholeWord: this.wholeWord.checked, regex: this.regex.checked }; }
  private request(): { table: string; scope: SearchScope; column?: string; search: string; replacement?: string; matchCase: boolean; wholeWord: boolean; regex: boolean } {
    if (!this.context?.table) throw new Error(this.t('Select a table to search.')); if (this.scope.value === 'selection' && !this.context.selection) throw new Error(this.t('Selection is unavailable. Select cells in Data, or choose Whole table explicitly.'));
    return { table: this.context.table!.name, scope: this.scope.value === 'selection' && this.context.selection ? this.context.selection : { type: 'table' }, column: this.columns.value || undefined, search: this.term.value, replacement: this.mode === 'replace' ? this.replacement.value : undefined, matchCase: this.matchCase.checked, wholeWord: this.wholeWord.checked, regex: this.regex.checked };
  }
  private signature(): string { return JSON.stringify(this.context?.sql ? this.options() : this.request()); }
  private signatureOrEmpty(): string { try { return this.signature(); } catch { return ''; } }
  private invalidate(): void { ++this.searchSeq; this.result = undefined; this.validated = ''; this.selected = -1; this.message = ''; this.count.textContent = ''; this.error.textContent = ''; this.renderNote(); this.updateControls(); }
  private scheduleSearch(delay: number): void {
    clearTimeout(this.searchTimer);
    this.invalidate();
    if (!this.open || !this.term.value) return;
    const blocked = this.scope.value === 'selection' && !this.selectionAvailable || this.mode === 'replace' && !this.writable;
    if (blocked) return;
    if (delay <= 0) { void this.search(); return; }
    this.searchTimer = setTimeout(() => void this.search(), delay);
  }
  /** Controls stay enabled while busy so keyboard focus never drops out of the dialog; actions check `busy` instead. */
  private updateControls(): void {
    this.applyButton.disabled = !this.validated || !this.writable;
    this.previous.disabled = this.next.disabled = !this.result?.samples.length;
    this.replaceOneButton.disabled = this.applyButton.disabled || !this.result?.samples.length;
    this.root.setAttribute('aria-busy', String(this.busy));
  }
  private setBusy(busy: boolean): void { this.busy = busy; this.updateControls(); }
  private showError(error: unknown): void { this.error.textContent = this.tDynamic(error instanceof Error ? error.message : String(error)); }
  private async search(autoLocate = true): Promise<void> {
    if (!this.open || !this.term.value) { this.invalidate(); return; }
    const blocked = this.scope.value === 'selection' && !this.selectionAvailable || this.mode === 'replace' && !this.writable;
    if (blocked) { this.renderNote(); return; }
    const signature = this.signatureOrEmpty(); if (!signature) return;
    const seq = ++this.searchSeq;
    this.result = undefined; this.validated = ''; this.selected = -1; this.message = ''; this.error.textContent = ''; this.renderNote(); this.setBusy(true); this.count.textContent = '…';
    let locateFirst = false;
    try {
      const result = this.context?.sql ? await this.context.sql.search(this.options()) : (await this.host.request({ type: this.mode === 'find' ? 'find' : 'replacePreview', ...this.request() })).search;
      if (seq !== this.searchSeq || this.signatureOrEmpty() !== signature || !this.open) return;
      if (!result) throw new Error(this.t('The editor received an empty response.'));
      this.result = result; this.validated = signature;
      if (autoLocate && result.samples.length > 0) { this.selected = 0; locateFirst = true; }
      this.renderStatus();
    }
    catch (error) { if (seq === this.searchSeq && this.signatureOrEmpty() === signature) { this.count.textContent = ''; this.showError(error); } }
    finally { if (seq === this.searchSeq) this.setBusy(false); }
    if (locateFirst && seq === this.searchSeq && this.open) await this.navigate(0, false);
  }
  private renderStatus(): void {
    const result = this.result; if (!result) return;
    if (result.count === 0) { this.count.textContent = this.t('0 matches'); return; }
    const pos = this.selected >= 0 ? this.selected + 1 : 1;
    const suffix = result.count > result.samples.length ? '+' : '';
    this.count.textContent = `${pos} / ${result.count.toLocaleString()}${suffix}`;
  }
  private async navigate(index: number, pulse = true): Promise<void> {
    const hit = this.result?.samples[index]; const token = this.result?.token; if (!hit || !token || this.busy) return;
    const focusedInput = document.activeElement === this.term ? this.term : document.activeElement === this.replacement ? this.replacement : undefined;
    this.setBusy(true);
    try {
      const target = this.context?.sql ? await this.context.sql.locate(token, hit) : await this.locate(token, hit, pulse); if (this.result?.token !== token) return;
      this.selected = index; this.restoreButton.hidden = false; this.error.textContent = ''; this.renderStatus();
      if (target) this.dodge(target);
      if (focusedInput && focusedInput.isConnected && document.activeElement !== focusedInput) focusedInput.focus({ preventScroll: true });
    } catch (error) { this.showError(error); } finally { this.setBusy(false); }
  }
  /** Move the panel to the other edge when it would hide the located match, after the editor finishes scrolling. */
  private dodge(target: LocateTarget): void {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const rect = target(); if (!rect || !this.open) return; const overlaps = (box: DOMRect) => rect.bottom > box.top && rect.top < box.bottom && rect.right > box.left && rect.left < box.right;
      if (!overlaps(this.root.getBoundingClientRect())) return; this.root.classList.toggle('docked-bottom');
      if (overlaps(this.root.getBoundingClientRect())) this.root.classList.toggle('docked-bottom');
    }));
  }
  private async move(direction: 1 | -1): Promise<void> { const length = this.result?.samples.length ?? 0; if (!length) return; await this.navigate(this.selected < 0 ? (direction === 1 ? 0 : length - 1) : (this.selected + direction + length) % length); }
  /** Replace the current match only (the first if none is current), then preview again and move to the following match. */
  private async replaceOne(): Promise<void> {
    if (this.busy || this.mode !== 'replace') return; if (!this.validated || this.validated !== this.signatureOrEmpty() || !this.result) { this.showError(new Error(this.t('Preview the current replacement before applying it.'))); return; }
    const result = this.result; const index = Math.max(0, this.selected); const hit = result.samples[index]; if (!hit) return; this.setBusy(true); let after: number | undefined; let replaced = false;
    try {
      const sql = this.context?.sql;
      if (sql) after = await sql.replaceOne(this.options(), result.token, hit);
      else { const response = await this.host.request({ type: 'replaceOne', ...this.request(), preview: result.token, target: { key: hit.key, column: hit.column } }); if (response.snapshot && this.context?.selection) this.context = { ...this.context, selection: { ...this.context.selection, snapshot: response.snapshot } }; await this.refresh(); }
      replaced = true;
    } catch (error) { this.showError(error); }
    finally { this.setBusy(false); }
    if (!replaced) return;
    // A fresh preview keeps counts and tokens exact. The replaced cell drops out unless it still matches, so the next match is at the same index, or just after it.
    await this.search(false); const samples = this.result?.samples ?? [];
    if (!samples.length) { this.message = this.t('All matches replaced.'); this.renderNote(); this.term.focus(); return; }
    let next = index;
    if (after !== undefined) next = samples.findIndex(item => Number(item.key.split(':')[0]) >= after!);
    else { const same = samples.findIndex(item => item.key === hit.key && item.column === hit.column); if (same >= 0) next = same + 1; }
    await this.navigate(next < 0 || next >= samples.length ? 0 : next); this.replacement.focus();
  }
  private async apply(): Promise<void> {
    if (this.busy) return; if (!this.validated || this.validated !== this.signatureOrEmpty()) { this.showError(new Error(this.t('Preview the current replacement before applying it.'))); return; } this.setBusy(true);
    try { const sql = this.context?.sql; const count = sql ? await sql.apply(this.options(), this.result!.token) : (await this.host.request({ type: 'replaceApply', ...this.request(), preview: this.result!.token })).search?.changes ?? 0; if (!sql) await this.refresh(); this.invalidate(); this.message = this.t(sql ? 'Replaced {count} occurrences in SQL text. SQL was not executed.' : 'Replaced {count} cells. Save to commit, or Undo to revert.', { count }); this.renderNote(); }
    catch (error) { this.showError(error); }
    finally { this.setBusy(false); this.term.focus(); }
  }
}
