// src/worker.ts 의 activate(orca) 를 Orca 가 넘기는 것과 같은 orca 객체로 돌린다. claude 는 띄우지 않고
// 가짜 runner 로 바꿔 끼운다.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { RunOptions } from './claude-runner'
import type { SessionConfig } from './claude-session'
import { createActivate } from './worker'

const INPUT = {
  language: 'typescript',
  instruction: 'x 를 count 로 바꿔줘',
  before: 'function f() {\n',
  selection: '  let x = 0\n',
  after: '}\n'
}

function fakeRunner(reply: string | Error) {
  const calls: RunOptions[] = []
  const runner = async (options: RunOptions) => {
    calls.push(options)
    if (reply instanceof Error) {
      throw reply
    }
    return reply
  }
  return { calls, runner }
}

test('claude 답에서 코드만 꺼내 돌려준다', async () => {
  const fake = fakeRunner('```ts\n  let count = 0\n```')
  const worker = await mountWorker({ default: createActivate(fake.runner) }, { host: mockHost() })
  assert.deepEqual(await worker.request('inlineEdit.run', INPUT), { code: '  let count = 0\n' })
  await worker.deactivate()
})

test('설정의 모델 · 경로 · 대기 시간을 runner 에 넘긴다', async () => {
  const fake = fakeRunner('ok')
  const host = mockHost({ settings: { model: 'haiku', claudePath: 'C:/tools/claude.exe', timeoutSeconds: 30 } })
  const worker = await mountWorker({ default: createActivate(fake.runner) }, { host })
  await worker.request('inlineEdit.run', INPUT)
  assert.equal(fake.calls[0].model, 'haiku')
  assert.equal(fake.calls[0].claudePath, 'C:/tools/claude.exe')
  assert.equal(fake.calls[0].timeoutMs, 30_000)
  assert.match(fake.calls[0].prompt, /Instruction: x 를 count 로 바꿔줘/)
  await worker.deactivate()
})

test('찾은 claude 설정 폴더를 runner 에 넘긴다', async () => {
  const fake = fakeRunner('ok')
  const seen: string[] = []
  const resolve = (setting: string) => {
    seen.push(setting)
    return 'C:/orca/claude-profiles/p1/home'
  }
  const host = mockHost({ settings: { claudeConfigDir: '' } })
  const worker = await mountWorker({ default: createActivate(fake.runner, resolve) }, { host })
  await worker.request('inlineEdit.run', INPUT)
  assert.deepEqual(seen, [''])
  assert.equal(fake.calls[0].configDir, 'C:/orca/claude-profiles/p1/home')
  await worker.deactivate()
})

test('지시가 비어 있으면 claude 를 부르지 않고 거절한다', async () => {
  const fake = fakeRunner('ok')
  const worker = await mountWorker({ default: createActivate(fake.runner) }, { host: mockHost() })
  await assert.rejects(worker.request('inlineEdit.run', { ...INPUT, instruction: '   ' }), /지시를 입력/)
  assert.equal(fake.calls.length, 0)
  await worker.deactivate()
})

test('claude 실행이 실패하면 그 이유로 거절한다', async () => {
  const fake = fakeRunner(Object.assign(new Error('claude 실행 실패: Not logged in'), { code: 'action_failed' }))
  const worker = await mountWorker({ default: createActivate(fake.runner) }, { host: mockHost() })
  await assert.rejects(worker.request('inlineEdit.run', INPUT), /Not logged in/)
  await worker.deactivate()
})

test('고른 코드를 지우라는 지시면 빈 코드를 그대로 돌려준다', async () => {
  const fake = fakeRunner('```\n```')
  const worker = await mountWorker({ default: createActivate(fake.runner) }, { host: mockHost() })
  assert.deepEqual(await worker.request('inlineEdit.run', INPUT), { code: '' })
  await worker.deactivate()
})

test('커서 자리에 넣을 코드가 비어 오면 거절한다', async () => {
  const fake = fakeRunner('```\n```')
  const worker = await mountWorker({ default: createActivate(fake.runner) }, { host: mockHost() })
  await assert.rejects(worker.request('inlineEdit.run', { ...INPUT, selection: '' }), /넣을 코드/)
  await worker.deactivate()
})

test('대기 시간 설정은 Orca 요청 상한보다 짧게 자른다', async () => {
  const fake = fakeRunner('ok')
  const worker = await mountWorker({ default: createActivate(fake.runner) }, { host: mockHost({ settings: { timeoutSeconds: 600 } }) })
  await worker.request('inlineEdit.run', INPUT)
  assert.equal(fake.calls[0].timeoutMs, 110_000)
  await worker.deactivate()
})

function fakeSession(reply: string) {
  const asked: { config: SessionConfig; text: string }[] = []
  const warmed: SessionConfig[] = []
  return {
    asked,
    warmed,
    warm: (config: SessionConfig) => void warmed.push(config),
    ask: async (config: SessionConfig, text: string) => {
      asked.push({ config, text })
      return reply
    },
    dispose: () => undefined,
    onTurn: null
  }
}

test('자동완성은 자동완성 모델 · 설정 폴더로 세션에 묻고 다듬은 제안을 돌려준다', async () => {
  const session = fakeSession('  return a + b;')
  const host = mockHost({ settings: { completionModel: 'sonnet' } })
  const worker = await mountWorker({ default: createActivate(fakeRunner('x').runner, () => 'C:/p', session) }, { host })
  const output = await worker.request('completion.suggest', { language: 'ts', before: 'f() {\n  return ', after: '\n}' })
  assert.deepEqual(output, { text: 'a + b;' })
  assert.equal(session.asked[0].config.model, 'sonnet')
  assert.equal(session.asked[0].config.configDir, 'C:/p')
  assert.match(session.asked[0].text, /return <CURSOR>/)
  await worker.deactivate()
})

test('자동완성 모델 기본값은 haiku, warm 은 세션을 미리 띄운다', async () => {
  const session = fakeSession('')
  const worker = await mountWorker({ default: createActivate(fakeRunner('x').runner, () => null, session) }, { host: mockHost() })
  assert.deepEqual(await worker.request('completion.warm'), { warmed: true })
  assert.equal(session.warmed[0].model, 'haiku')
  await worker.deactivate()
})
