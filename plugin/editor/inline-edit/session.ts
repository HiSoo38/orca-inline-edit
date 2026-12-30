// 인라인 편집 한 번(Ctrl+K 로 열고 수락 · 거절로 닫기까지)의 상태와, 그 상태를 화면에 그리는 장식.
//   prompt  : 지시 입력 칸이 열려 있다. 고칠 범위는 파란 배경.
//   loading : Claude 답을 기다리는 중.
//   review  : 새 코드가 들어가 있다. 새 줄은 초록 배경, 원래 코드는 그 위에 빨간 취소선 블록.
import { Decoration, EditorView, StateEffect, StateField, WidgetType } from '../../vendor/core.js'
import type { EditorState, Range } from '@codemirror/state'
import type { DecorationSet } from '@codemirror/view'

export type Phase = 'prompt' | 'loading' | 'review'

export type Session = {
  id: number
  phase: Phase
  /** 고칠(또는 새로 들어간) 코드의 범위. 사용자가 다른 곳을 고쳐도 위치를 따라간다. */
  from: number
  to: number
  /** 처음 고르던 때의 코드. 거절하면 이걸로 되돌린다. */
  original: string
  /** loading 이 끝나면 돌아갈 단계(첫 요청이면 prompt, 추가 지시면 review). */
  returnPhase: 'prompt' | 'review'
  error: string | null
}

export const setSession = StateEffect.define<Session | null>()

export const sessionField = StateField.define<Session | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setSession)) {
        return effect.value
      }
    }
    if (value && tr.docChanged) {
      // 범위 바로 앞뒤에 친 글자는 범위에 넣지 않는다(시작은 오른쪽, 끝은 왼쪽에 붙임).
      const from = tr.changes.mapPos(value.from, 1)
      const to = Math.max(from, tr.changes.mapPos(value.to, -1))
      return { ...value, from, to }
    }
    return value
  }
})

/** 원래 코드를 빨간 취소선으로 보여 주는 블록. 고친 줄 바로 위에 붙는다. */
class RemovedWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  eq(other: RemovedWidget) {
    return other.text === this.text
  }
  toDOM() {
    const pre = document.createElement('pre')
    pre.className = 'cm-ie-removed'
    pre.textContent = this.text.replace(/\n$/, '')
    return pre
  }
}

/** 패널(입력 칸 · 버튼)은 화면이 다시 그려져도 같은 DOM 을 쓴다 — 입력 중인 글자와 포커스가 안 날아가게. */
export class PanelWidget extends WidgetType {
  constructor(
    readonly key: string,
    readonly element: HTMLElement
  ) {
    super()
  }
  eq(other: PanelWidget) {
    return other.key === this.key
  }
  toDOM() {
    return this.element
  }
  ignoreEvent() {
    return true
  }
}

const targetMark = Decoration.mark({ class: 'cm-ie-target' })
const addedLine = Decoration.line({ class: 'cm-ie-added' })

export function sessionDecorations(
  state: EditorState,
  session: Session | null,
  panel: HTMLElement
): DecorationSet {
  if (!session) {
    return Decoration.none
  }
  const doc = state.doc
  const lineStart = doc.lineAt(session.from).from
  const ranges: Range<Decoration>[] = [
    Decoration.widget({
      widget: new PanelWidget(`${session.id}`, panel),
      block: true,
      side: -2
    }).range(lineStart)
  ]

  if (session.phase === 'review') {
    if (session.original.length > 0) {
      ranges.push(Decoration.widget({ widget: new RemovedWidget(session.original), block: true, side: -1 }).range(lineStart))
    }
    if (session.to > session.from) {
      const last = doc.lineAt(Math.max(session.from, session.to - 1)).number
      for (let n = doc.lineAt(session.from).number; n <= last; n++) {
        ranges.push(addedLine.range(doc.line(n).from))
      }
    }
  } else if (session.to > session.from) {
    ranges.push(targetMark.range(session.from, session.to))
  }
  return Decoration.set(ranges, true)
}

export const sessionTheme = EditorView.baseTheme({
  '.cm-ie-target': { backgroundColor: 'rgba(56, 132, 255, 0.18)' },
  '.cm-ie-added': { backgroundColor: 'rgba(46, 160, 67, 0.18)' },
  '.cm-ie-removed': {
    margin: '0',
    padding: '0 0 0 4px',
    font: 'inherit',
    whiteSpace: 'pre-wrap',
    textDecoration: 'line-through',
    opacity: '0.75',
    backgroundColor: 'rgba(248, 81, 73, 0.16)'
  },
  '.cm-ie-panel': {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '6px',
    margin: '4px 0',
    padding: '6px 8px',
    border: '1px solid var(--orca-border, rgba(128,128,128,0.4))',
    borderRadius: '6px',
    backgroundColor: 'var(--orca-card, var(--orca-background, transparent))',
    fontFamily: 'system-ui, sans-serif',
    fontSize: '12px'
  },
  '.cm-ie-input': {
    flex: '1 1 260px',
    minWidth: '160px',
    padding: '4px 6px',
    border: '1px solid var(--orca-border, rgba(128,128,128,0.4))',
    borderRadius: '4px',
    color: 'inherit',
    backgroundColor: 'var(--orca-input, transparent)',
    font: 'inherit',
    outline: 'none'
  },
  '.cm-ie-input:focus': { borderColor: 'rgba(56, 132, 255, 0.9)' },
  '.cm-ie-button': {
    padding: '3px 8px',
    border: '1px solid var(--orca-border, rgba(128,128,128,0.4))',
    borderRadius: '4px',
    color: 'inherit',
    backgroundColor: 'transparent',
    font: 'inherit',
    cursor: 'pointer'
  },
  '.cm-ie-button-primary': { backgroundColor: 'rgba(46, 160, 67, 0.85)', borderColor: 'transparent', color: '#fff' },
  '.cm-ie-status': { flexBasis: '100%', opacity: '0.7' },
  '.cm-ie-error': { flexBasis: '100%', color: 'rgb(248, 81, 73)' }
})
