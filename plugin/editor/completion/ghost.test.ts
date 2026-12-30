// 제안 상태만 본다(EditorState 는 DOM 없이 돈다).
import { assert, test } from 'orca/testing'
import { EditorState } from '../../vendor/core.js'
import { ghostField, setGhost } from './ghost'

function stateWithGhost(doc: string, pos: number, text: string) {
  const state = EditorState.create({ doc, selection: { anchor: pos }, extensions: [ghostField] })
  return state.update({ effects: setGhost.of({ pos, text }) }).state
}

test('제안과 같은 글자를 치면 친 만큼 줄어든다', () => {
  const state = stateWithGhost('return ', 7, 'a + b;')
  const next = state.update({ changes: { from: 7, insert: 'a ' }, selection: { anchor: 9 } }).state
  assert.deepEqual(next.field(ghostField), { pos: 9, text: '+ b;' })
})

test('제안 끝까지 치면 제안이 사라진다', () => {
  const state = stateWithGhost('x', 1, 'y')
  assert.equal(state.update({ changes: { from: 1, insert: 'y' }, selection: { anchor: 2 } }).state.field(ghostField), null)
})

test('제안과 다른 글자를 치면 버린다', () => {
  const state = stateWithGhost('return ', 7, 'a + b;')
  assert.equal(state.update({ changes: { from: 7, insert: 'z' }, selection: { anchor: 8 } }).state.field(ghostField), null)
})

test('커서가 제안 자리를 떠나면 버린다', () => {
  const state = stateWithGhost('return ', 7, 'a + b;')
  assert.equal(state.update({ selection: { anchor: 0 } }).state.field(ghostField), null)
})

test('다른 곳을 고치면 버린다', () => {
  const state = stateWithGhost('return ', 7, 'a + b;')
  assert.equal(state.update({ changes: { from: 0, insert: '  ' } }).state.field(ghostField), null)
})
