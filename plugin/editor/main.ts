// 커스텀 에디터 본체. CodeMirror 에디터를 띄우고 Orca 문서(orca.document.session)와 내용을 맞추며,
// 인라인 편집(Ctrl+K) 요청을 플러그인 워커로 보낸다. editor/entries/*.ts 가 언어를 정해 mount 를 부른다.
import {
  Compartment,
  EditorState,
  EditorView,
  autocompletion,
  bracketMatching,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  crosshairCursor,
  defaultKeymap,
  drawSelection,
  dropCursor,
  foldGutter,
  foldKeymap,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSelectionMatches,
  highlightSpecialChars,
  history,
  historyKeymap,
  indentOnInput,
  indentWithTab,
  keymap,
  lineNumbers,
  rectangularSelection,
  searchKeymap
} from '../vendor/core.js'
import type { Extension } from '@codemirror/state'
import { tabCompletion } from './completion/index'
import { closeInlineEdit, inlineEdit, type RequestEdit } from './inline-edit/index'
import { LANGUAGES, type LanguageId } from './languages'
import { readSettings, type Settings } from '../src/settings'
import { editorTheme, isDarkMode, type Typography } from './theme'
import '../src/protocol'

function basicSetup(): Extension {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab
    ])
  ]
}

async function readTypography(): Promise<Typography | null> {
  if (!orca.host.has('editor.readTypography')) {
    return null
  }
  try {
    return await orca.host.call('editor.readTypography')
  } catch {
    return null
  }
}

export async function mount(languageId: LanguageId): Promise<void> {
  const document$ = orca.document
  if (!document$) {
    throw new Error('이 파일은 Orca 커스텀 에디터에서만 열 수 있습니다.')
  }
  document.body.style.margin = '0'

  // merge 를 주지 않는다 — 저장 안 한 수정이 있는데 디스크 파일이 바뀌면 Orca 기본 안내 띠가 뜨고 사용자가 고른다.
  const session = await document$.session<string>()
  const language = LANGUAGES[languageId]
  const themeSlot = new Compartment()
  let typography = await readTypography()

  // Orca 는 플러그인 요청을 최대 120초까지만 기다린다. claude 쪽 대기 시간(최대 110초)이 먼저 끝난다.
  const requestEdit: RequestEdit = (input, signal) =>
    orca.plugin.request('inlineEdit.run', input, { signal, timeoutMs: 120_000 })

  // 설정 화면에서 바꾸면 onDidChange 로 다시 읽어 자동완성 사용 · 대기 시간을 바로 따른다.
  let settings: Settings = await readSettings(orca)
  orca.settings.onDidChange(() => {
    void readSettings(orca).then((next) => {
      settings = next
    })
  })
  if (settings.completionEnabled) {
    void orca.plugin.request('completion.warm').catch(() => undefined)
  }

  // 바깥에서 파일이 바뀐 걸 에디터에 반영할 때는 다시 Orca 로 보내지 않는다.
  let applyingOutside = false
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: session.value,
      extensions: [
        basicSetup(),
        language.extension(),
        themeSlot.of(editorTheme(isDarkMode(), typography)),
        EditorState.readOnly.of(session.readOnly),
        // 자동완성을 인라인 편집보다 먼저 둔다 — 제안이 떠 있을 때 Esc 는 제안만 버린다.
        tabCompletion({
          language: language.label,
          request: (input, signal) => orca.plugin.request('completion.suggest', input, { signal, timeoutMs: 40_000 }),
          enabled: () => settings.completionEnabled,
          delayMs: () => settings.completionDelayMs
        }),
        inlineEdit(language.label, requestEdit),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applyingOutside) {
            session.change(update.state.doc.toString())
          }
        })
      ]
    })
  })
  view.focus()

  session.onReplace((value) => {
    applyingOutside = true
    try {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        effects: closeInlineEdit()
      })
    } finally {
      applyingOutside = false
    }
  })

  const reapplyTheme = () => view.dispatch({ effects: themeSlot.reconfigure(editorTheme(isDarkMode(), typography)) })
  orca.on('theme', reapplyTheme)
  orca.on('editor.typography.changed', (next) => {
    typography = next
    reapplyTheme()
  })
  // 저장 단축키를 누르면 Orca 가 먼저 묻는다 — 아직 안 보낸 수정을 그때 바로 보낸다.
  orca.on('editor.flush', () => session.flush())
}
