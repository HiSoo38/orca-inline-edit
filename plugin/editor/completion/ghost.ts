// Tab 자동완성 제안(회색 글자)의 상태와 화면 표시.
// 제안은 커서 자리(pos)에 붙어 보이고, 사용자가 제안과 같은 글자를 치면 그만큼 줄어들며 남는다.
import { Decoration, EditorView, StateEffect, StateField, WidgetType } from '../../vendor/core.js'
import type { Transaction } from '@codemirror/state'

export type Ghost = { pos: number; text: string }

export const setGhost = StateEffect.define<Ghost | null>()

/** 이번 변경이 제안 자리에서 제안 첫 글자들을 그대로 친 것이면, 친 만큼 줄인 제안을 돌려준다. */
function consumeTyped(ghost: Ghost, tr: Transaction): Ghost | null {
  const changes: { from: number; to: number; text: string }[] = []
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    changes.push({ from: fromA, to: toA, text: inserted.toString() })
  })
  const [change] = changes
  if (changes.length !== 1 || change.from !== ghost.pos || change.to !== ghost.pos) {
    return null
  }
  if (change.text.length === 0 || !ghost.text.startsWith(change.text)) {
    return null
  }
  const rest = ghost.text.slice(change.text.length)
  return rest.length > 0 ? { pos: ghost.pos + change.text.length, text: rest } : null
}

export const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setGhost)) {
        return effect.value
      }
    }
    if (!value) {
      return null
    }
    if (tr.docChanged) {
      return consumeTyped(value, tr)
    }
    // 커서가 제안 자리를 떠나면 제안을 버린다.
    if (tr.selection && tr.state.selection.main.head !== value.pos) {
      return null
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
