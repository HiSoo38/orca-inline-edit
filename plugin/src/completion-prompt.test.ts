import { assert, test } from 'orca/testing'
import { AFTER_CHARS, BEFORE_CHARS, MAX_LINES, buildCompletionPrompt, cleanCompletion } from './completion-prompt'

const REQ = { language: 'TypeScript', before: 'function sum(a, b) {\n  return ', after: '\n}\n' }

test('커서 자리에 <CURSOR> 를 넣어 보낸다', () => {
  assert.match(buildCompletionPrompt(REQ), /return <CURSOR>\n\}/)
})

test('커서에서 먼 앞뒤 코드는 자른다', () => {
  const prompt = buildCompletionPrompt({ language: 'ts', before: `${'A'.repeat(BEFORE_CHARS)}NEAR`, after: `NEXT${'B'.repeat(AFTER_CHARS)}` })
  assert.match(prompt, /NEAR<CURSOR>NEXT/)
  assert.ok(prompt.length < BEFORE_CHARS + AFTER_CHARS + 100)
})

test('<EMPTY> 나 빈 답은 제안 없음', () => {
  assert.equal(cleanCompletion('<EMPTY>', REQ), '')
  assert.equal(cleanCompletion('  \n', REQ), '')
})

test('모델이 커서 줄을 처음부터 다시 쓰면 이미 친 부분을 뗀다', () => {
  assert.equal(cleanCompletion('  return a + b;', REQ), 'a + b;')
})

test('들여쓰기를 빼고 다시 써도 이미 친 부분을 뗀다', () => {
  assert.equal(cleanCompletion('return a + b;', REQ), 'a + b;')
})

test('새 줄 제안의 앞 들여쓰기는 지키고 끝 공백만 뗀다', () => {
  const req = { language: 'ts', before: 'if (x) {\n', after: '\n}' }
  assert.equal(cleanCompletion('  run()\n', req), '  run()')
})

test('답 끝이 커서 뒤 글자와 겹치면 겹친 만큼 뗀다', () => {
  const req = { language: 'ts', before: 'console.log(', after: ')\n' }
  assert.equal(cleanCompletion("'hi')", req), "'hi'")
})

test('제 짝이 있는 괄호는 커서 뒤 글자와 겹쳐도 지우지 않는다', () => {
  const req = { language: 'ts', before: 'console.log(', after: ')\n' }
  assert.equal(cleanCompletion('getValue()', req), 'getValue()')
  assert.equal(cleanCompletion('items[0]', { language: 'ts', before: 'foo(', after: ']' }), 'items[0]')
})

test('따옴표도 짝이 안 맞을 때만 뗀다', () => {
  const req = { language: 'ts', before: "say('", after: "')" }
  assert.equal(cleanCompletion("hello')", req), 'hello')
})

test('코드 울타리와 끝 공백을 걷어 낸다', () => {
  assert.equal(cleanCompletion('```ts\na + b;\n```\n', REQ), 'a + b;')
})

test('너무 긴 제안은 줄 수를 자른다', () => {
  const long = Array.from({ length: MAX_LINES + 5 }, (_, i) => `line${i}`).join('\n')
  assert.equal(cleanCompletion(long, REQ).split('\n').length, MAX_LINES)
})
