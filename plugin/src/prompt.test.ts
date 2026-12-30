import { assert, test } from 'orca/testing'
import { CONTEXT_CHARS, buildPrompt, extractCode } from './prompt'

test('답 전체를 감싼 코드 블록의 안쪽만 꺼낸다', () => {
  assert.equal(extractCode('```ts\nconst a = 1\n```', 'const b = 1'), 'const a = 1')
})

test('앞뒤 설명이 붙은 답에서는 첫 번째 코드 블록을 쓴다', () => {
  const reply = '고쳤습니다:\n```js\nlet count = 0\n```\n이렇게 바꿨어요.'
  assert.equal(extractCode(reply, 'let x = 0'), 'let count = 0')
})

test('마크다운처럼 코드 안에 ``` 가 있어도 바깥 울타리만 벗긴다', () => {
  const reply = '```markdown\n# 제목\n```bash\nnpm i\n```\n```'
  assert.equal(extractCode(reply, '# 옛 제목'), '# 제목\n```bash\nnpm i\n```')
})

test('코드 블록이 두 개 온 답이면 첫 블록만 쓴다', () => {
  const reply = '```ts\nconst a = 1\n```\n\n```ts\nconst b = 2\n```'
  assert.equal(extractCode(reply, 'x'), 'const a = 1')
})

test('빈 코드 블록은 빈 코드로 본다', () => {
  assert.equal(extractCode('```\n```', 'x'), '')
})

test('코드 블록이 없으면 답 전체를 코드로 본다', () => {
  assert.equal(extractCode('  return total\n', 'return sum'), 'return total')
})

test('선택이 줄바꿈으로 끝났으면 결과도 줄바꿈으로 끝나게 맞춘다', () => {
  assert.equal(extractCode('```\na()\n```', 'b()\n'), 'a()\n')
})

test('선택이 줄바꿈 없이 끝났으면 결과 끝 줄바꿈을 지운다', () => {
  assert.equal(extractCode('a()\n\n', 'b()'), 'a()')
})

test('CRLF 답을 LF 로 바꾼다', () => {
  assert.equal(extractCode('```\r\na()\r\nb()\r\n```', 'x'), 'a()\nb()')
})

test('프롬프트에 언어 · 지시 · 선택 영역 · 앞뒤 코드가 들어간다', () => {
  const prompt = buildPrompt({
    language: 'typescript',
    instruction: 'x 를 count 로',
    before: 'function f() {\n',
    selection: '  let x = 0\n',
    after: '}\n'
  })
  assert.match(prompt, /Language: typescript/)
  assert.match(prompt, /Instruction: x 를 count 로/)
  assert.match(prompt, /SELECTION:\n<<<\n {2}let x = 0\n/)
  assert.match(prompt, /CODE BEFORE SELECTION:\n<<<\nfunction f\(\) \{/)
})

test('선택이 비면 커서 자리에 넣는 요청으로 적는다', () => {
  const prompt = buildPrompt({ language: 'java', instruction: '로그 추가', before: 'a', selection: '', after: 'b' })
  assert.match(prompt, /CURSOR \(empty selection\):/)
})

test('큰 파일은 선택 영역에 가까운 쪽만 남기고 자른다', () => {
  const before = `${'A'.repeat(CONTEXT_CHARS)}NEAR_BEFORE`
  const after = `NEAR_AFTER${'B'.repeat(CONTEXT_CHARS)}`
  const prompt = buildPrompt({ language: 'ts', instruction: 'x', before, selection: 's', after })
  assert.match(prompt, /NEAR_BEFORE/)
  assert.match(prompt, /NEAR_AFTER/)
  assert.ok(prompt.length < CONTEXT_CHARS * 2 + 500)
})
