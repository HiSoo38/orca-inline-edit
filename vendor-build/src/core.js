// 에디터 본체가 쓰는 CodeMirror 부품. plugin/vendor/core.js 로 묶인다.
export { EditorState, StateEffect, StateField, Compartment, Transaction, Prec } from '@codemirror/state'
export {
  EditorView,
  Decoration,
  WidgetType,
  ViewPlugin,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightSpecialChars
} from '@codemirror/view'
export { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
export {
  syntaxHighlighting,
  HighlightStyle,
  indentOnInput,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentUnit
} from '@codemirror/language'
export { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
export {
  closeBrackets,
  closeBracketsKeymap,
  autocompletion,
  completionKeymap,
  completionStatus
} from '@codemirror/autocomplete'
export { tags } from '@lezer/highlight'
