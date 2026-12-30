/*
Purpose: Detect cell syntax languages and provide lightweight CodeMirror editing and static SQL highlighting.
*/
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, insertNewline } from '@codemirror/commands';
import { sql, SQLite } from '@codemirror/lang-sql';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';

export type CellLanguage = 'plain' | 'json' | 'sql' | 'xml' | 'markdown' | 'yaml';

const MAX_JSON_DETECT_BYTES = 256 * 1024;
const SQL_PREFIX_RE = /^(?:create\s+(?:temp(?:orary)?\s+)?(?:virtual\s+table|table|unique\s+index|index|view|trigger)\b|select\s|insert\s|update\s|delete\s|with\s|pragma\s|alter\s+table\b|drop\s)/i;
const XML_PROLOG_RE = /^(?:<\?xml\b|<!doctype\s+html\b)/i;
const XML_OPEN_TAG_RE = /^<[a-zA-Z][\w:-]*(?:\s[^>]*)?>/;
const XML_CLOSE_OR_SELF_RE = /<\/[a-zA-Z][\w:-]*>|\/>/;
const MARKDOWN_COL_RE = /^(?:markdown|md)$/i;
const MD_FENCE_RE = /```/;
const MD_HEADING_RE = /^#{1,6}\s+\S/m;
const MD_LINK_RE = /\[[^\]\n]+\]\([^)\s]+\)/;
const MD_TASK_LIST_RE = /^\s*[-*+]\s+\[[ xX]\]/m;
const MD_BLOCKQUOTE_RE = /^\s*>\s+\S/m;
const MD_LIST_RE = /^\s*(?:[-*+]|\d+\.)\s+\S/m;
const MD_EMPHASIS_OR_CODE_RE = /\*\*[^*\n]+\*\*|`[^`\n]+`/;
const YAML_DOC_START_RE = /^---\s*$/;
const YAML_KV_RE = /^[a-zA-Z_][\w.-]*:(?:\s+\S.*|\s*)$/;

function stripLeadingSqlComments(text: string): string {
  let index = 0;
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index]!)) index++;
    if (text[index] === '-' && text[index + 1] === '-') {
      const newline = text.indexOf('\n', index + 2);
      if (newline === -1) return '';
      index = newline + 1;
      continue;
    }
    if (text[index] === '/' && text[index + 1] === '*') {
      const close = text.indexOf('*/', index + 2);
      if (close === -1) return '';
      index = close + 2;
      continue;
    }
    break;
  }
  return text.slice(index);
}

function isMarkdown(columnName: string, trimmed: string): boolean {
  if (MD_FENCE_RE.test(trimmed) || MD_TASK_LIST_RE.test(trimmed) || MD_LINK_RE.test(trimmed)) {
    return true;
  }
  const hasHeading = MD_HEADING_RE.test(trimmed);
  const hasQuote = MD_BLOCKQUOTE_RE.test(trimmed);
  const hasList = MD_LIST_RE.test(trimmed);
  const hasInline = MD_EMPHASIS_OR_CODE_RE.test(trimmed);
  const signals = Number(hasHeading) + Number(hasQuote) + Number(hasList) + Number(hasInline);
  const isMultiline = /\r?\n/.test(trimmed);
  if (isMultiline && (hasHeading || (hasQuote && (hasHeading || hasList)) || signals >= 2)) {
    return true;
  }
  if (MARKDOWN_COL_RE.test(columnName) && signals >= 1) {
    return true;
  }
  return false;
}

function isYaml(trimmed: string): boolean {
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('<')) return false;
  const lines = trimmed.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line.trim().length > 0 && !line.trimStart().startsWith('#'));
  if (lines.length < 2) return false;
  const kvCount = lines.filter(line => YAML_KV_RE.test(line)).length;
  if (YAML_DOC_START_RE.test(lines[0]!) && kvCount >= 1) return true;
  return kvCount >= 2;
}

/** Detect whether a cell value should use JSON, SQL, HTML/XML, Markdown, or YAML syntax highlighting. */
export function detectCellLanguage(columnName: string, _columnType: string, text: string): CellLanguage {
  const trimmed = text.trim();
  if (!trimmed) return 'plain';
  if (trimmed.length <= MAX_JSON_DETECT_BYTES && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // Not valid JSON; continue checking other heuristics.
    }
  }
  if (columnName.toLowerCase() === 'sql') return 'sql';
  const stripped = stripLeadingSqlComments(trimmed);
  if (stripped && SQL_PREFIX_RE.test(stripped)) return 'sql';
  const xmlTrimmed = trimmed.replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
  if (XML_PROLOG_RE.test(xmlTrimmed) || (XML_OPEN_TAG_RE.test(xmlTrimmed) && XML_CLOSE_OR_SELF_RE.test(xmlTrimmed))) {
    return 'xml';
  }
  if (!MD_FENCE_RE.test(trimmed) && isYaml(trimmed)) return 'yaml';
  if (isMarkdown(columnName, trimmed)) return 'markdown';
  return 'plain';
}

/** Shared light/dark theme-aware HighlightStyle tokens used by SQL workspace and cell dialogs. */
export const neatHighlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.propertyName, tags.tagName, tags.heading, tags.meta], color: 'var(--sql-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.attributeName, tags.link], color: 'var(--sql-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--sql-number)' },
  { tag: [tags.comment, tags.quote], color: 'var(--muted)' },
  { tag: [tags.operator, tags.punctuation, tags.monospace, tags.strong, tags.emphasis], color: 'var(--fg)' },
]);

export const jsonLanguage = StreamLanguage.define<{ expectKey: boolean; stack: ('object' | 'array')[] }>({
  startState: () => ({ expectKey: false, stack: [] }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    const ch = stream.peek();
    if (ch === '{') {
      stream.next();
      state.stack.push('object');
      state.expectKey = true;
      return 'punctuation';
    }
    if (ch === '}') {
      stream.next();
      state.stack.pop();
      state.expectKey = false;
      return 'punctuation';
    }
    if (ch === '[') {
      stream.next();
      state.stack.push('array');
      state.expectKey = false;
      return 'punctuation';
    }
    if (ch === ']') {
      stream.next();
      state.stack.pop();
      state.expectKey = false;
      return 'punctuation';
    }
    if (ch === ':') {
      stream.next();
      state.expectKey = false;
      return 'punctuation';
    }
    if (ch === ',') {
      stream.next();
      state.expectKey = state.stack[state.stack.length - 1] === 'object';
      return 'punctuation';
    }
    if (ch === '"') {
      const isKey = state.expectKey;
      stream.next();
      let escaped = false;
      while (!stream.eol()) {
        const next = stream.next();
        if (escaped) {
          escaped = false;
          continue;
        }
        if (next === '\\') {
          escaped = true;
          continue;
        }
        if (next === '"') break;
      }
      if (isKey) {
        state.expectKey = false;
        return 'propertyName';
      }
      return 'string';
    }
    if (stream.match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/)) {
      return 'number';
    }
    if (stream.match(/^(?:true|false)\b/)) {
      return 'bool';
    }
    if (stream.match(/^null\b/)) {
      return 'null';
    }
    stream.next();
    return null;
  },
});

export const xmlLanguage = StreamLanguage.define<{ inTag: boolean; inComment: boolean; quote: string | null }>({
  startState: () => ({ inTag: false, inComment: false, quote: null }),
  token(stream, state) {
    if (state.inComment) {
      const end = stream.string.indexOf('-->', stream.pos);
      if (end !== -1) {
        stream.pos = end + 3;
        state.inComment = false;
      } else {
        stream.skipToEnd();
      }
      return 'comment';
    }
    if (state.quote) {
      const quote = state.quote;
      while (!stream.eol()) {
        if (stream.next() === quote) {
          state.quote = null;
          break;
        }
      }
      return 'string';
    }
    if (state.inTag) {
      if (stream.eatSpace()) return null;
      if (stream.match(/^\/>/) || stream.eat('>')) {
        state.inTag = false;
        return 'punctuation';
      }
      if (stream.eat('=')) return 'operator';
      const ch = stream.peek();
      if (ch === '"' || ch === "'") {
        state.quote = stream.next()!;
        while (!stream.eol()) {
          if (stream.next() === state.quote) {
            state.quote = null;
            break;
          }
        }
        return 'string';
      }
      if (stream.match(/^[a-zA-Z_][\w:.-]*/)) return 'attributeName';
      stream.next();
      return null;
    }
    if (stream.match(/^<!--/)) {
      state.inComment = true;
      const end = stream.string.indexOf('-->', stream.pos);
      if (end !== -1) {
        stream.pos = end + 3;
        state.inComment = false;
      } else {
        stream.skipToEnd();
      }
      return 'comment';
    }
    if (stream.match(/^<[!?][^>]*>/)) return 'meta';
    if (stream.match(/^<\/[a-zA-Z][\w:.-]*\s*>/)) return 'tagName';
    if (stream.match(/^<[a-zA-Z][\w:.-]*/)) {
      state.inTag = true;
      return 'tagName';
    }
    if (stream.match(/^&[a-zA-Z0-9#]+;/)) return 'atom';
    stream.next();
    return null;
  },
});

export const markdownLanguage = StreamLanguage.define<{ inFence: boolean }>({
  startState: () => ({ inFence: false }),
  token(stream, state) {
    if (state.inFence) {
      if (stream.sol() && stream.match(/^\s*```.*$/)) {
        state.inFence = false;
        return 'meta';
      }
      stream.skipToEnd();
      return 'monospace';
    }
    if (stream.sol()) {
      if (stream.match(/^\s*```.*$/)) {
        state.inFence = true;
        return 'meta';
      }
      if (stream.match(/^#{1,6}\s+.*$/)) return 'heading';
      if (stream.match(/^\s*(?:---+|\*\*\*+|___+)\s*$/)) return 'meta';
      if (stream.match(/^\s*>/)) return 'quote';
      if (stream.match(/^\s*[-*+]\s+\[[ xX]\]/)) return 'keyword';
      if (stream.match(/^\s*(?:[-*+]|\d+\.)(?=\s)/)) return 'punctuation';
    }
    if (stream.match(/^`[^`]+`/)) return 'monospace';
    if (stream.match(/^\[[^\]]+\]\([^)\s]+\)/)) return 'link';
    if (stream.match(/^\*\*[^*\n]+\*\*/) || stream.match(/^__[^_\n]+__/)) return 'strong';
    if (stream.match(/^\*[^*\n]+\*/) || stream.match(/^_[^_\n]+_/)) return 'emphasis';
    stream.next();
    return null;
  },
});

export const yamlLanguage = StreamLanguage.define<{ expectValue: boolean }>({
  startState: () => ({ expectValue: false }),
  token(stream, state) {
    if (stream.sol()) {
      state.expectValue = false;
      if (stream.match(/^(?:---|\.\.\.)\s*$/)) return 'meta';
    }
    if (stream.eatSpace()) return null;
    if (stream.peek() === '#') {
      stream.skipToEnd();
      return 'comment';
    }
    if (!state.expectValue) {
      if (stream.match(/^-(?=\s|$)/)) return 'punctuation';
      if (stream.match(/^[a-zA-Z_][\w.-]*(?=\s*:)/)) return 'propertyName';
      if (stream.eat(':')) {
        state.expectValue = true;
        return 'punctuation';
      }
      stream.next();
      return null;
    }
    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
      const quote = stream.next()!;
      let escaped = false;
      while (!stream.eol()) {
        const next = stream.next();
        if (escaped) {
          escaped = false;
          continue;
        }
        if (quote === '"' && next === '\\') {
          escaped = true;
          continue;
        }
        if (next === quote) break;
      }
      return 'string';
    }
    if (stream.match(/^(?:true|false|yes|no|on|off)\b/i)) return 'bool';
    if (stream.match(/^(?:null|~)\b/i)) return 'null';
    if (stream.match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?=\s|$|#)/)) return 'number';
    if (stream.match(/^[:,\[\]{}]/)) return 'punctuation';
    stream.next();
    return null;
  },
});

const sqlStaticHighlighter = tagHighlighter([
  { tag: tags.keyword, class: 'neat-tok-keyword' },
  { tag: [tags.string, tags.special(tags.string)], class: 'neat-tok-string' },
  { tag: [tags.number, tags.bool, tags.null], class: 'neat-tok-number' },
  { tag: tags.comment, class: 'neat-tok-comment' },
  { tag: [tags.operator, tags.punctuation], class: 'neat-tok-operator' },
]);

/** Render SQLite SQL as a static, leak-free syntax-highlighted <pre> element. */
export function highlightSqlReadOnly(sqlText: string): HTMLElement {
  const pre = document.createElement('pre');
  pre.className = 'neat-sql-code';
  if (!sqlText) return pre;
  const tree = SQLite.language.parser.parse(sqlText);
  let cursor = 0;
  highlightTree(tree, sqlStaticHighlighter, (from, to, classes) => {
    if (from > cursor) pre.appendChild(document.createTextNode(sqlText.slice(cursor, from)));
    const span = document.createElement('span');
    span.className = classes;
    span.textContent = sqlText.slice(from, to);
    pre.appendChild(span);
    cursor = to;
  });
  if (cursor < sqlText.length) pre.appendChild(document.createTextNode(sqlText.slice(cursor)));
  return pre;
}

export type CodeEditorHandle = {
  root: HTMLElement;
  getValue(): string;
  setDisabled(disabled: boolean): void;
  focus(): void;
  destroy(): void;
};

/** Create a lightweight CodeMirror editor/viewer for supported cell syntax languages. */
export function createCodeEditor(options: {
  value: string;
  language: Exclude<CellLanguage, 'plain'>;
  readOnly: boolean;
  ariaLabel: string;
  onSubmit?: () => void;
}): CodeEditorHandle {
  const root = document.createElement('div');
  root.className = 'neat-code-editor';
  const editableCompartment = new Compartment();
  const nonce = document.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content ?? '';
  const languageExtension =
    options.language === 'sql'
      ? sql({ dialect: SQLite })
      : options.language === 'json'
        ? jsonLanguage
        : options.language === 'xml'
          ? xmlLanguage
          : options.language === 'markdown'
            ? markdownLanguage
            : yamlLanguage;
  const extensions = [
    languageExtension,
    syntaxHighlighting(neatHighlightStyle),
    EditorView.lineWrapping,
    EditorView.cspNonce.of(nonce),
    EditorView.contentAttributes.of({ 'aria-label': options.ariaLabel }),
    editableCompartment.of([
      EditorState.readOnly.of(options.readOnly),
      EditorView.editable.of(true),
    ]),
    history(),
    keymap.of([
      ...(!options.readOnly ? [{ key: 'Shift-Enter', run: insertNewline }] : []),
      ...defaultKeymap,
      ...historyKeymap,
    ]),
    ...(!options.readOnly && options.onSubmit
      ? [
          EditorView.domEventHandlers({
            keydown: event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                options.onSubmit?.();
                return true;
              }
              return false;
            },
          }),
        ]
      : []),
  ];
  const view = new EditorView({
    parent: root,
    state: EditorState.create({ doc: options.value, extensions }),
  });
  return {
    root,
    getValue: () => view.state.doc.toString(),
    setDisabled(disabled: boolean) {
      view.dispatch({
        effects: editableCompartment.reconfigure([
          EditorState.readOnly.of(options.readOnly || disabled),
          EditorView.editable.of(!disabled),
        ]),
      });
      root.classList.toggle('neat-code-disabled', disabled);
      view.contentDOM.setAttribute('aria-disabled', String(disabled));
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
