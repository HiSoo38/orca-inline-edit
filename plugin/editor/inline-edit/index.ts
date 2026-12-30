// Ctrl+K(또는 Ctrl+I) 인라인 편집. 코드를 고르고 지시를 쓰면 워커가 claude 로 고친 코드를 받아
// 그 자리에 넣고, 사용자가 수락(Ctrl+Enter) · 거절(Esc)한다. 수락 전에도 추가 지시로 다시 고칠 수 있다.
import { Decoration, EditorView, keymap, Prec, ViewPlugin } from '../../vendor/core.js'
import type { Extension } from '@codemirror/state'
import type { ViewUpdate } from '@codemirror/view'
import type { EditRequest } from '../../src/protocol'
import { trimContext } from '../../src/prompt'
import { padInsertion } from './insertion'
import { setSession, sessionDecorations, sessionField, sessionTheme, type Session } from './session'

export type RequestEdit = (input: EditRequest, signal: AbortSignal) => Promise<{ code: string }>

const HINT: Record<Session['phase'], string> = {
  prompt: 'Enter 실행 · Esc 닫기',
  loading: 'Claude 가 고치는 중… · Esc 취소',
  review: '수락 Ctrl+Enter · 거절 Esc · 더 고칠 점을 쓰고 Enter'
}

/**
 * 고른 범위를 줄 단위로 넓힌다 — 코드는 줄 중간에서 잘리면 들여쓰기가 깨진다.
 * 아무것도 안 골랐으면 커서 자리. 단 빈 줄(공백만 있는 줄)이면 그 공백까지 범위로 잡아, 새 코드의
 * 들여쓰기가 기존 공백에 덧붙지 않게 한다.
 */
function targetRange(view: EditorView): { from: number; to: number } {
  const { doc, selection } = view.state
  const main = selection.main
  if (main.empty) {
    const line = doc.lineAt(main.head)
    if (line.length > 0 && line.text.trim() === '') {
      return { from: line.from, to: line.to }
    }
    return { from: main.head, to: main.head }
  }
  const from = doc.lineAt(main.from).from
  const endLine = doc.lineAt(main.to)
  if (main.to === endLine.from && main.to > from) {
    return { from, to: main.to }
  }
  return { from, to: Math.min(doc.length, endLine.to + 1) }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isCancel(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === 'cancelled' || (error as { name?: string } | null)?.name === 'AbortError'
}

/** 패널 DOM 과 단계 전환을 맡는다. 에디터 하나에 하나. */
class InlineEditController {
  readonly panel = document.createElement('div')
  private readonly input = document.createElement('input')
  private readonly status = document.createElement('div')
  private readonly error = document.createElement('div')
  private readonly acceptButton = document.createElement('button')
  private readonly rejectButton = document.createElement('button')
  private nextId = 1
  private abort: AbortController | null = null

  constructor(
    private readonly view: EditorView,
    private readonly language: string,
    private readonly requestEdit: RequestEdit
  ) {
    this.panel.className = 'cm-ie-panel'
    this.input.className = 'cm-ie-input'
    this.input.spellcheck = false
    this.status.className = 'cm-ie-status'
    this.error.className = 'cm-ie-error'
    this.acceptButton.className = 'cm-ie-button cm-ie-button-primary'
    this.acceptButton.textContent = '수락'
    this.rejectButton.className = 'cm-ie-button'
    this.rejectButton.textContent = '거절'
    this.panel.append(this.input, this.acceptButton, this.rejectButton, this.error, this.status)

    this.input.addEventListener('keydown', (event) => this.onInputKey(event))
    this.acceptButton.addEventListener('mousedown', (event) => event.preventDefault())
    this.rejectButton.addEventListener('mousedown', (event) => event.preventDefault())
    this.acceptButton.addEventListener('click', () => this.accept())
    this.rejectButton.addEventListener('click', () => this.reject())
  }

  get session(): Session | null {
    return this.view.state.field(sessionField)
  }

  /** 상태가 바뀔 때마다 패널 글자 · 버튼을 맞춘다. */
  sync(session: Session | null) {
    if (!session) {
      return
    }
    const loading = session.phase === 'loading'
    const review = session.phase === 'review' || (loading && session.returnPhase === 'review')
    // disabled 로 끄면 포커스가 빠져 Esc(취소)가 안 먹는다. readOnly 는 포커스를 지킨다.
    this.input.readOnly = loading
    this.input.placeholder = review
      ? '더 고칠 점 (Enter)'
      : session.original.trim() === ''
        ? '여기에 넣을 코드를 설명해 주세요 (예: 입력값 검사 추가)'
        : '선택한 코드를 어떻게 바꿀까요? (예: 에러 처리 추가)'
    this.acceptButton.hidden = !review
    this.rejectButton.hidden = !review
    this.acceptButton.disabled = loading
    this.rejectButton.disabled = loading
    this.status.textContent = HINT[session.phase]
    this.error.textContent = session.error ?? ''
    this.error.hidden = !session.error
  }

  open(): boolean {
    // 읽기 전용 파일은 화면만 바뀌고 저장되지 않으므로 열지 않는다.
    if (this.view.state.readOnly) {
      return false
    }
    if (this.session) {
      this.focusInput()
      return true
    }
    const { from, to } = targetRange(this.view)
    this.input.value = ''
    this.view.dispatch({
      effects: setSession.of({
        id: this.nextId++,
        phase: 'prompt',
        from,
        to,
        original: this.view.state.doc.sliceString(from, to),
        returnPhase: 'prompt',
        error: null
      })
    })
    this.focusInput()
    return true
  }

  private focusInput() {
    requestAnimationFrame(() => this.input.focus())
  }

  private update(patch: Partial<Session>) {
    const session = this.session
    if (session) {
      this.view.dispatch({ effects: setSession.of({ ...session, ...patch }) })
    }
  }

  /** 기다리던 claude 요청을 멈춘다(워커가 프로세스를 끝낸다). */
  abortPending() {
    this.abort?.abort()
    this.abort = null
  }

  private close() {
    this.abortPending()
    this.view.dispatch({ effects: setSession.of(null) })
    this.view.focus()
  }

  async submit() {
    const session = this.session
    const instruction = this.input.value.trim()
    if (!session || session.phase === 'loading' || instruction.length === 0) {
      return
    }
    const doc = this.view.state.doc
    const returnPhase = session.phase === 'review' ? 'review' : 'prompt'
    const selection = doc.sliceString(session.from, session.to)
    const abort = new AbortController()
    this.abort = abort
    // 첫 요청이면 거절 때 돌아갈 코드를 지금 범위로 다시 잡는다 — 패널을 연 뒤 손으로 고친 줄이 거절로 사라지지 않게.
    this.update({ phase: 'loading', returnPhase, error: null, ...(returnPhase === 'prompt' ? { original: selection } : {}) })

    try {
      const context = trimContext(doc.sliceString(0, session.from), doc.sliceString(session.to))
      const { code } = await this.requestEdit(
        { language: this.language, instruction, selection, ...context },
        abort.signal
      )
      const current = this.session
      if (abort.signal.aborted || !current || current.id !== session.id) {
        return
      }
      this.abort = null
      this.input.value = ''
      const insert = current.from === current.to ? this.padAtCursor(code, current.from) : code
      this.view.dispatch({
        changes: { from: current.from, to: current.to, insert },
        effects: setSession.of({ ...current, phase: 'review', to: current.from + insert.length, error: null }),
        userEvent: 'input.inline-edit'
      })
      this.focusInput()
    } catch (error) {
      const current = this.session
      if (abort.signal.aborted || isCancel(error) || !current || current.id !== session.id) {
        return
      }
      this.abort = null
      this.update({ phase: returnPhase, error: errorMessage(error) })
      this.focusInput()
    }
  }

  private padAtCursor(code: string, pos: number): string {
    const line = this.view.state.doc.lineAt(pos)
    return padInsertion(code, line.text.slice(0, pos - line.from), line.text.slice(pos - line.from))
  }

  /** loading 이면 요청만 멈추고, review 면 원래 코드로 되돌리고, prompt 면 닫는다. */
  cancel(): boolean {
    const session = this.session
    if (!session) {
      return false
    }
    if (session.phase === 'loading') {
      this.abortPending()
      this.update({ phase: session.returnPhase, error: null })
      this.focusInput()
    } else if (session.phase === 'review') {
      this.reject()
    } else {
      this.close()
    }
    return true
  }

  accept(): boolean {
    const session = this.session
    if (!session || session.phase !== 'review') {
      return false
    }
    this.close()
    return true
  }

  reject(): boolean {
    const session = this.session
    if (!session || session.phase !== 'review') {
      return false
    }
    this.view.dispatch({
      changes: { from: session.from, to: session.to, insert: session.original },
      effects: setSession.of(null),
      userEvent: 'input.inline-edit'
    })
    this.view.focus()
    return true
  }

  private onInputKey(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.isComposing) {
      return
    }
    const mod = event.ctrlKey || event.metaKey
    if (event.key === 'Enter' && mod) {
      event.preventDefault()
      this.accept()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void this.submit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      this.cancel()
    }
  }

  destroy() {
    this.abort?.abort()
  }
}

export function inlineEdit(language: string, requestEdit: RequestEdit): Extension {
  let controller: InlineEditController | null = null

  const plugin = ViewPlugin.define((view) => {
    controller = new InlineEditController(view, language, requestEdit)
    return {
      update(update: ViewUpdate) {
        const before = update.startState.field(sessionField)
        const after = update.state.field(sessionField)
        if (before !== after) {
          controller?.sync(after)
        }
        // 바깥 변경 등으로 세션이 닫혔으면 기다리던 요청도 멈춘다 — 버릴 답에 구독 사용량을 쓰지 않게.
        if (before && !after) {
          controller?.abortPending()
        }
      },
      destroy() {
        controller?.destroy()
      }
    }
  })

  const decorations = EditorView.decorations.compute([sessionField], (state) =>
    controller ? sessionDecorations(state, state.field(sessionField), controller.panel) : Decoration.none
  )

  return [
    sessionField,
    plugin,
    decorations,
    sessionTheme,
    Prec.highest(
      keymap.of([
        { key: 'Mod-k', run: () => controller?.open() ?? false },
        { key: 'Mod-i', run: () => controller?.open() ?? false },
        { key: 'Mod-Enter', run: () => controller?.accept() ?? false },
        { key: 'Escape', run: () => controller?.cancel() ?? false }
      ])
    )
  ]
}

/** 파일이 바깥에서 통째로 바뀌면(디스크 변경 · 충돌 병합) 진행 중인 인라인 편집을 접는다. */
export function closeInlineEdit(): ReturnType<typeof setSession.of> {
  return setSession.of(null)
}
