import { assert, test } from 'orca/testing'
import { padInsertion } from './insertion'

test('커서 앞에 글자가 있으면 다음 줄에서 시작한다', () => {
  assert.equal(padInsertion('function foo() {}', '}', ''), '\nfunction foo() {}')
})

test('커서 뒤에 글자가 있으면 그 글자를 다음 줄로 민다', () => {
  assert.equal(padInsertion('import a from "a"', '', 'import b from "b"'), 'import a from "a"\n')
})

test('줄 가운데면 앞뒤로 줄을 나눈다', () => {
  assert.equal(padInsertion('x()', 'a();', ' b();'), '\nx()\n')
})

test('빈 줄이면 그대로 넣고 끝 줄바꿈은 뗀다', () => {
  assert.equal(padInsertion('x()\n', '', ''), 'x()')
})

test('빈 코드는 그대로 둔다', () => {
  assert.equal(padInsertion('', 'a', 'b'), '')
})
