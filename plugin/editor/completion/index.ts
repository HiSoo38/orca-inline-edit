// Tab 자동완성. 타이핑이 잠깐 멈추면 커서 앞뒤 코드를 워커로 보내 회색 제안을 받아 보여 준다.
// Tab 수락 · Esc 버리기 · Alt+\ 바로 요청. 제안이 없을 때의 Tab 은 원래대로 들여쓰기다.
import { EditorView, Prec, ViewPlugin, completionStatus, keymap } from '../../vendor/core.js'
import type { Extension } from '@codemirror/state'
import type { ViewUpdate } from '@codemirror/view'
import { AFTER_CHARS, BEFORE_CHARS } from '../../src/completion-prompt'
import type { CompletionRequest } from '../../src/protocol'
import { sessionField } from '../inline-edit/session'
import { ghostField, ghostTheme, setGhost } from './ghost'

export type RequestCompletion = (input: CompletionRequest, signal: AbortSignal) => Promise<{ text: string }>

export type CompletionOptions = {
  language: string
  request: RequestCompletion
  /** 설정 「자동완성 사용」 · 「자동완성 대기 시간」. 바뀌면 바로 따른다. */
  enabled: () => boolean
  delayMs: () => number
}

/** 커서 뒤에 이 글자들만 있으면 줄 끝으로 본다 — `foo(|)` 처럼 닫는 괄호 앞에서도 제안한다. */
const LINE_END_TAIL = /^[\s)\]}>'"`;,]*$/

/** 지금 자리에서 제안을 받아도 되는지. 고른 영역 · 인라인 편집 중 · 자동완성 목록이 떠 있을 때는 안 묻는다. */
function canSuggest(view: EditorView): boolean {
  const { state } = view
  const main = state.selection.main
  if (!main.empty || state.readOnly || state.field(sessionField) || completionStatus(state) !== null) {
    return false
  }
  const line = state.doc.lineAt(main.head)
  return LINE_END_TAIL.test(line.text.slice(main.head - line.from))
}

class CompletionController {
  private timer: ReturnType<typeof setTimeout> | null = null
  /** 요청마다 올린다. 답이 왔을 때 이 값이 바뀌었으면 그 사이 사용자가 움직인 것이라 버린다. */
  private seq = 0
  private pending: AbortController | null = null
  /** 바로 앞에 물었는데 제안이 없던 자리. 같은 자리 · 같은 내용이면 다시 묻지 않는다. */
  private emptyAt: string | null = null

  constructor(
    private readonly view: EditorView,
    private readonly options: CompletionOptions
  ) {}

  onUpdate(update: ViewUpdate) {
    if (!update.docChanged && !update.selectionSet) {
      return
    }
    this.seq++
    this.clearTimer()
    this.abortPending()
    // 글자 · Enter 를 치거나 제안을 받았을 때만 묻는다. 지우기 · 붙여넣기 · 끌어 놓기 · 커서 이동 뒤에는 묻지 않는다.
    const typed = update.transactions.some(
      (tr) => tr.isUserEvent('input') && !tr.isUserEvent('input.paste') && !tr.isUserEvent('input.drop')
    )
    // 제안을 따라 치는 중이면(제안이 아직 남아 있으면) 새로 묻지 않는다.
    if (typed && !update.state.field(ghostField) && this.options.enabled()) {
      this.timer = setTimeout(() => void this.suggest(), this.options.delayMs())
    }
  }

  async suggest(): Promise<boolean> {
    this.clearTimer()
    if (!canSuggest(this.view)) {
      return false
    }
    const seq = ++this.seq
    const { state } = this.view
    const pos = state.selection.main.head
    const input: CompletionRequest = {
      language: this.options.language,
      before: state.doc.sliceString(Math.max(0, pos - BEFORE_CHARS), pos),
      after: state.doc.sliceString(pos, Math.min(state.doc.length, pos + AFTER_CHARS))
    }
    const spot = `${pos}\u0000${input.before.slice(-200)}\u0000${input.after.slice(0, 80)}`
    if (spot === this.emptyAt) {
      return false
    }
    this.abortPending()
    const abort = new AbortController()
    this.pending = abort
    try {
      const { text } = await this.options.request(input, abort.signal)
      if (seq !== this.seq) {
        return true
      }
      this.emptyAt = text.length === 0 ? spot : null
      if (text.length > 0 && canSuggest(this.view)) {
        this.view.dispatch({ effects: setGhost.of({ pos, text }) })
      }
    } catch {
      // 자동완성 실패는 조용히 넘긴다 — 타이핑을 방해하지 않게. 워커가 원인을 orca plugin logs 에 남긴다.
    } finally {
      if (this.pending === abort) {
        this.pending = null
      }
    }
    return true
  }

  private abortPending() {
    this.pending?.abort()
    this.pending = null
  }

  accept(): boolean {
    const ghost = this.view.state.field(ghostField)
    if (!ghost) {
      return false
    }
    this.view.dispatch({
      changes: { from: ghost.pos, insert: ghost.text },
      selection: { anchor: ghost.pos + ghost.text.length },
      effects: setGhost.of(null),
      userEvent: 'input.complete',
      scrollIntoView: true
    })
    return true
  }

  dismiss(): boolean {
    if (!this.view.state.field(ghostField)) {
      return false
    }
    this.seq++
    this.view.dispatch({ effects: setGhost.of(null) })
    return true
  }

  private clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  destroy() {
    this.seq++
    this.clearTimer()
    this.abortPending()
  }
}

export function tabCompletion(options: CompletionOptions): Extension {
  let controller: CompletionController | null = null

  const plugin = ViewPlugin.define((view) => {
    controller = new CompletionController(view, options)
    return {
      update: (update: ViewUpdate) => controller?.onUpdate(update),
      destroy: () => controller?.destroy()
    }
  })

  return [
    ghostField,
    ghostTheme,
    plugin,
    Prec.highest(
      keymap.of([
        { key: 'Tab', run: () => controller?.accept() ?? false },
        { key: 'Escape', run: () => controller?.dismiss() ?? false },
        // 「자동완성 사용」을 꺼도 Alt+\ 로 직접 부르는 건 된다(README 에 적어 둠).
        {
          key: 'Alt-\\',
          run: () => {
            void controller?.suggest()
            return true
          }
        }
      ])
    )
  ]
}
