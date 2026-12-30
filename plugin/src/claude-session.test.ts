// 켜 둔 claude 를 가짜 프로세스로 흉내 낸다. 받은 줄(stdin)을 보고 stream-json result 줄로 답한다.
import { assert, test } from 'orca/testing'
import { ClaudeSession, STREAM_ARGS, type SessionConfig } from './claude-session'

type FakeChild = {
  command: string
  args: readonly string[]
  env: Record<string, string | undefined> | undefined
  inputs: string[]
  killed: boolean
  reply(text: string, isError?: boolean): void
  exit(code: number): void
  fail(code: string): void
}

function fakeSpawn() {
  const children: FakeChild[] = []
  const spawnFn = ((command: string, args: readonly string[], options: { env?: Record<string, string | undefined> }) => {
    const listeners: Record<string, ((value: never) => void)[]> = {}
    const emit = (event: string, value: unknown) => (listeners[event] ?? []).forEach((l) => l(value as never))
    const on = (event: string, listener: (value: never) => void) => {
      listeners[event] = [...(listeners[event] ?? []), listener]
    }
    const fake: FakeChild = {
      command,
      args,
      env: options.env,
      inputs: [],
      killed: false,
      reply: (text, isError = false) => emit('stdout', `${JSON.stringify({ type: 'result', result: text, is_error: isError })}\n`),
      exit: (code) => emit('close', code),
      fail: (code) => emit('error', Object.assign(new Error(code), { code }))
    }
    children.push(fake)
    const child = {
      stdout: { setEncoding() {}, on: (_e: string, l: (value: never) => void) => on('stdout', l) },
      stderr: { setEncoding() {}, on: (_e: string, l: (value: never) => void) => on('stderr', l) },
      stdin: {
        on() {},
        write(data: string) {
          fake.inputs.push(JSON.parse(data).message.content)
          return true
        },
        end() {}
      },
      kill() {
        fake.killed = true
        return true
      },
      on(event: string, listener: (value: never) => void) {
        on(event, listener)
        return child
      }
    }
    return child
  }) as never
  return { children, spawnFn }
}

const CONFIG: SessionConfig = { claudePath: 'claude', model: 'haiku', systemPrompt: 'SYS', configDir: null }
const LIMITS = { maxTurns: 3, idleMs: 60_000, turnTimeoutMs: 1_000, backoffMs: 60_000 }
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test('stream-json 으로 띄우고 질문 하나에 답 하나를 받는다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const answer = session.ask(CONFIG, 'Q1')
  assert.deepEqual(fake.children[0].args.slice(-STREAM_ARGS.length), STREAM_ARGS)
  assert.deepEqual(fake.children[0].inputs, ['Q1'])
  fake.children[0].reply('A1')
  assert.equal(await answer, 'A1')
  session.dispose()
})

test('같은 프로세스로 이어서 묻는다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const first = session.ask(CONFIG, 'Q1')
  fake.children[0].reply('A1')
  await first
  const second = session.ask(CONFIG, 'Q2')
  fake.children[0].reply('A2')
  assert.equal(await second, 'A2')
  assert.equal(fake.children.length, 1)
  session.dispose()
})

test('답을 기다리는 동안 새 질문이 둘 오면, 앞의 대기 질문은 빈 답으로 끝내고 마지막 것만 보낸다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const first = session.ask(CONFIG, 'Q1')
  const skipped = session.ask(CONFIG, 'Q2')
  const latest = session.ask(CONFIG, 'Q3')
  assert.equal(await skipped, '')
  fake.children[0].reply('A1')
  assert.equal(await first, 'A1')
  await tick()
  assert.deepEqual(fake.children[0].inputs, ['Q1', 'Q3'])
  fake.children[0].reply('A3')
  assert.equal(await latest, 'A3')
  session.dispose()
})

test('maxTurns 만큼 답하면 새 프로세스로 바꾼다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  for (let i = 0; i < LIMITS.maxTurns; i++) {
    const answer = session.ask(CONFIG, `Q${i}`)
    fake.children[0].reply(`A${i}`)
    await answer
  }
  assert.equal(fake.children[0].killed, true)
  const next = session.ask(CONFIG, 'Q-next')
  assert.equal(fake.children.length, 2)
  fake.children[1].reply('fresh')
  assert.equal(await next, 'fresh')
  session.dispose()
})

test('모델 등 설정이 바뀌면 새 프로세스로 띄운다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const first = session.ask(CONFIG, 'Q1')
  fake.children[0].reply('A1')
  await first
  const second = session.ask({ ...CONFIG, model: 'sonnet' }, 'Q2')
  assert.equal(fake.children.length, 2)
  assert.ok(fake.children[1].args.includes('sonnet'))
  fake.children[1].reply('A2')
  assert.equal(await second, 'A2')
  session.dispose()
})

test('설정 폴더를 CLAUDE_CONFIG_DIR 로 넘긴다', () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  session.warm({ ...CONFIG, configDir: 'C:/orca/claude-profiles/p1/home' })
  assert.equal(fake.children[0].env?.CLAUDE_CONFIG_DIR, 'C:/orca/claude-profiles/p1/home')
  session.dispose()
})

test('PATH 에 claude 가 없으면 설치 위치로 다시 띄워 같은 질문을 보낸다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const answer = session.ask(CONFIG, 'Q1')
  fake.children[0].fail('ENOENT')
  assert.equal(fake.children.length, 2)
  assert.match(fake.children[1].command, /\.local[\\/]bin[\\/]claude/)
  assert.deepEqual(fake.children[1].inputs, ['Q1'])
  fake.children[1].reply('A1')
  assert.equal(await answer, 'A1')
  session.dispose()
})

test('프로세스가 죽으면 진행 중 · 대기 중 질문을 모두 거절하고, 다음 질문 때 새로 띄운다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const running = session.ask(CONFIG, 'Q1')
  const waiting = session.ask(CONFIG, 'Q2')
  fake.children[0].exit(1)
  await assert.rejects(running, /종료 코드 1/)
  await assert.rejects(waiting, /종료 코드 1/)
  const next = session.ask(CONFIG, 'Q3')
  assert.equal(fake.children.length, 2)
  fake.children[1].reply('A3')
  assert.equal(await next, 'A3')
  session.dispose()
})

test('spawn 이 그 자리에서 예외를 던지면(.cmd 등) 진행 · 대기 질문을 안내 문구로 거절한다', async () => {
  const session = new ClaudeSession((() => {
    throw Object.assign(new Error('spawn EINVAL'), { code: 'EINVAL' })
  }) as never, LIMITS)
  await assert.rejects(session.ask({ ...CONFIG, claudePath: 'C:/npm/claude.cmd' }, 'Q1'), /claude\.exe/)
  session.dispose()
})

test('취소된 대기 질문은 보내지 않고 빈 답으로 끝낸다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const running = session.ask(CONFIG, 'Q1')
  const controller = new AbortController()
  const waiting = session.ask(CONFIG, 'Q2', controller.signal)
  controller.abort()
  assert.equal(await waiting, '')
  fake.children[0].reply('A1')
  assert.equal(await running, 'A1')
  await tick()
  assert.deepEqual(fake.children[0].inputs, ['Q1'])
  session.dispose()
})

test('연달아 두 번 죽으면 잠시 새로 띄우지 않고 바로 거절한다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  for (let i = 0; i < 2; i++) {
    const answer = session.ask(CONFIG, `Q${i}`)
    fake.children[i].exit(1)
    await assert.rejects(answer, /종료 코드 1/)
  }
  await assert.rejects(session.ask(CONFIG, 'Q3'), /종료 코드 1/)
  assert.equal(fake.children.length, 2)
  session.dispose()
})

test('턴마다 걸린 시간 · 입력 토큰을 onTurn 으로 알린다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const turns: unknown[] = []
  session.onTurn = (info) => turns.push(info.turn)
  const answer = session.ask(CONFIG, 'Q1')
  fake.children[0].reply('A1')
  await answer
  assert.deepEqual(turns, [1])
  session.dispose()
})

test('claude 가 오류 결과를 주면 그 질문만 거절한다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, LIMITS)
  const answer = session.ask(CONFIG, 'Q1')
  fake.children[0].reply('rate limited', true)
  await assert.rejects(answer, /rate limited/)
  session.dispose()
})

test('답이 너무 늦으면 timeout 으로 거절하고 프로세스를 버린다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, { ...LIMITS, turnTimeoutMs: 20 })
  await assert.rejects(session.ask(CONFIG, 'Q1'), (error) => (error as { code?: string }).code === 'timeout')
  assert.equal(fake.children[0].killed, true)
  session.dispose()
})

test('한동안 안 쓰면 프로세스를 끈다', async () => {
  const fake = fakeSpawn()
  const session = new ClaudeSession(fake.spawnFn, { ...LIMITS, idleMs: 20 })
  session.warm(CONFIG)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(fake.children[0].killed, true)
  session.dispose()
})
