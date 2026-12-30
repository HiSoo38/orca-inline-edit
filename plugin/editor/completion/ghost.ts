// Tab 자동완성 제안(회색 글자)의 상태와 화면 표시.
// 제안은 커서 자리(pos)에 붙어 보이고, 사용자가 제안과 같은 글자를 치면 그만큼 줄어들며 남는다.
import { Decoration, EditorView, StateEffect, StateField, WidgetType, completionStatus } from '../../vendor/core.js'
import type { EditorState, Transaction } from '@codemirror/state'
import { sessionField } from '../inline-edit/session'

export type Ghost = { pos: number; text: string }

export const setGhost = StateEffect.define<Ghost | null>()

/** closeBrackets 가 여는 글자와 함께 넣는 닫는 글자. */
const AUTO_CLOSE: Record<string, string> = { '(': ')', '[': ']', '{': '}', "'": "'", '"': '"', '`': '`' }

/** 제안에서 앞 글자 하나를 친 것으로 보고 줄인다. 다 쓰면 null. */
function advance(ghost: Ghost, count: number, dropTrailing: string | null = null): Ghost | null {
  let rest = ghost.text.slice(count)
  // 여는 괄호를 쳐서 닫는 괄호가 문서에 이미 들어갔으면, 제안 끝의 같은 닫는 괄호는 겹치므로 뗀다.
  if (dropTrailing && rest.endsWith(dropTrailing)) {
    rest = rest.slice(0, -dropTrailing.length)
  }
  return rest.length > 0 ? { pos: ghost.pos + count, text: rest } : null
}

/** 이번 변경이 제안 자리에서 제안 첫 글자들을 그대로 친 것이면, 친 만큼 줄인 제안을 돌려준다. */
function consumeTyped(ghost: Ghost, tr: Transaction): Ghost | null {
  const changes: { from: number; to: number; text: string }[] = []
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    changes.push({ from: fromA, to: toA, text: inserted.toString() })
  })
  const [change] = changes
  if (changes.length !== 1 || change.from !== ghost.pos || change.to !== ghost.pos || change.text.length === 0) {
    return null
  }
  if (ghost.text.startsWith(change.text)) {
    return advance(ghost, change.text.length)
  }
  // closeBrackets: `(` 를 치면 `()` 가 한 번에 들어간다. 여는 글자만 친 것으로 본다.
  const [open, close] = change.text
  if (change.text.length === 2 && AUTO_CLOSE[open] === close && ghost.text.startsWith(open)) {
    return advance(ghost, 1, close)
  }
  return null
}

/** CodeMirror 자동완성 목록이 열렸거나 인라인 편집(Ctrl+K)이 열리면 회색 제안을 지운다 — 둘이 겹쳐 보이지 않게. */
function hidesGhost(state: EditorState): boolean {
  return completionStatus(state) === 'active' || state.field(sessionField, false) != null
}

export const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setGhost)) {
        return effect.value
      }
    }
    if (!value || hidesGhost(tr.state)) {
      return null
    }
    if (tr.docChanged) {
      return consumeTyped(value, tr)
    }
    if (tr.selection && tr.state.selection.main.head !== value.pos) {
      // 자동으로 닫힌 괄호 위에서 그 괄호를 치면 글은 그대로고 커서만 한 칸 간다 — 제안을 한 글자 줄인다.
      const steppedOver =
        tr.state.selection.main.head === value.pos + 1 &&
        tr.state.doc.sliceString(value.pos, value.pos + 1) === value.text[0]
      // 그 밖에 커서가 제안 자리를 떠나면 제안을 버린다.
      return steppedOver ? advance(value, 1) : null
    }
    return value
  },
  provide: (field) =>
    EditorView.decorations.from(field, (ghost) =>
      ghost ? Decoration.set([Decoration.widget({ widget: new GhostWidget(ghost.text), side: 1 }).range(ghost.pos)]) : Decoration.none
    )
})

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  eq(other: GhostWidget) {
    return other.text === this.text
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'cm-ghost'
    span.textContent = this.text
    return span
  }
}

export const ghostTheme = EditorView.baseTheme({
  '.cm-ghost': { opacity: '0.45', whiteSpace: 'pre', pointerEvents: 'none' }
})
