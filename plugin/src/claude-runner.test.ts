// claude 를 실제로 띄우지 않고, 가짜 spawn 으로 프로세스의 출력 · 종료 · 에러를 흉내 낸다.
import { assert, test } from 'orca/testing'
import { claudeArgs, createClaudeRunner, type RunOptions } from './claude-runner'

type Script = { stdout?: string; stderr?: string; exitCode?: number; error?: { code: string }; hang?: boolean }

function fakeSpawn(scripts: Script[]) {
  const spawned: {
    command: string
    args: readonly string[]
    env: Record<string, string | undefined> | undefined
    stdin: string
    killed: boolean
  }[] = []
  const spawnFn = ((command: string, args: readonly string[], spawnOptions: { env?: Record<string, string | undefined> }) => {
    const script = scripts[spawned.length] ?? {}
    const record = { command, args, env: spawnOptions.env, stdin: '', killed: false }
    spawned.push(record)
    const listeners: Record<string, ((value: never) => void)[]> = {}
    const emit = (event: string, value: unknown) => (listeners[event] ?? []).forEach((l) => l(value as never))
    const stream = (name: string) => ({
      setEncoding() {},
      on(_event: string, listener: (chunk: string) => void) {
        listeners[name] = [...(listeners[name] ?? []), listener as never]
      }
    })
    const child = {
      stdout: stream('stdout'),
      stderr: stream('stderr'),
      stdin: {
        on() {},
        end(data: string) {
          record.stdin = data
          if (script.hang) {
            return
          }
          setTimeout(() => {
            if (script.error) {
              emit('error', Object.assign(new Error('spawn failed'), script.error))
              return
            }
            if (script.stdout) emit('stdout', script.stdout)
            if (script.stderr) emit('stderr', script.stderr)
            emit('close', script.exitCode ?? 0)
          }, 0)
        }
      },
      kill() {
        record.killed = true
        return true
      },
      on(event: string, listener: (value: never) => void) {
        listeners[event] = [...(listeners[event] ?? []), listener]
        return child
      }
    }
    return child
  }) as never
  return { spawned, spawnFn }
}

function options(overrides: Partial<RunOptions> = {}): RunOptions {
  return {
    claudePath: 'claude',
    model: 'sonnet',
    systemPrompt: 'SYS',
    prompt: 'PROMPT',
    timeoutMs: 5_000,
    signal: new AbortController().signal,
    configDir: null,
    ...overrides
  }
}

test('도구 · MCP · 사용자 설정 · 세션 저장을 끄고 모델을 넘긴다', () => {
  const args = claudeArgs('haiku', 'SYS')
  assert.deepEqual(args, [
    '-p', '--model', 'haiku', '--tools', '', '--strict-mcp-config', '--no-session-persistence',
    '--setting-sources', '', '--system-prompt', 'SYS'
  ])
})

test('이미 취소된 요청이면 프로세스를 띄우지 않는다', async () => {
  const fake = fakeSpawn([{ stdout: 'ok' }])
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(createClaudeRunner(fake.spawnFn)(options({ signal: controller.signal })), /취소/)
  assert.equal(fake.spawned.length, 0)
})

test('.cmd 경로라 실행할 수 없으면 claude.exe 를 넣으라고 알린다', async () => {
  const fake = fakeSpawn([{ error: { code: 'EINVAL' } }])
  await assert.rejects(createClaudeRunner(fake.spawnFn)(options({ claudePath: 'C:/npm/claude.cmd' })), /claude\.exe/)
})

test('프롬프트를 stdin 으로 넘기고 stdout 을 돌려준다', async () => {
  const fake = fakeSpawn([{ stdout: '```\nok\n```' }])
  const reply = await createClaudeRunner(fake.spawnFn)(options())
  assert.equal(reply, '```\nok\n```')
  assert.equal(fake.spawned[0].stdin, 'PROMPT')
})

test('설정 폴더가 있으면 CLAUDE_CONFIG_DIR 로 넘긴다', async () => {
  const fake = fakeSpawn([{ stdout: 'ok' }])
  await createClaudeRunner(fake.spawnFn)(options({ configDir: 'C:/orca/claude-profiles/p1/home' }))
  assert.equal(fake.spawned[0].env?.CLAUDE_CONFIG_DIR, 'C:/orca/claude-profiles/p1/home')
})

test('설정 폴더가 없으면 CLAUDE_CONFIG_DIR 을 덮어쓰지 않는다', async () => {
  const fake = fakeSpawn([{ stdout: 'ok' }])
  await createClaudeRunner(fake.spawnFn)(options({ configDir: null }))
  assert.equal(fake.spawned[0].env, process.env)
})

test('PATH 에 claude 가 없으면 설치 위치의 claude 로 다시 시도한다', async () => {
  const fake = fakeSpawn([{ error: { code: 'ENOENT' } }, { stdout: 'ok' }])
  assert.equal(await createClaudeRunner(fake.spawnFn)(options()), 'ok')
  assert.equal(fake.spawned.length, 2)
  assert.match(fake.spawned[1].command, /\.local[\\/]bin[\\/]claude/)
})

test('직접 지정한 경로가 없으면 설정을 고치라고 알린다', async () => {
  const fake = fakeSpawn([{ error: { code: 'ENOENT' } }])
  await assert.rejects(createClaudeRunner(fake.spawnFn)(options({ claudePath: 'D:/none/claude.exe' })), /claude 실행 파일/)
  assert.equal(fake.spawned.length, 1)
})

test('0 이 아닌 코드로 끝나면 출력 끝부분을 이유로 붙인다', async () => {
  const fake = fakeSpawn([{ stdout: 'Not logged in · Please run /login', exitCode: 1 }])
  await assert.rejects(createClaudeRunner(fake.spawnFn)(options()), /Not logged in/)
})

test('취소하면 프로세스를 끝내고 cancelled 로 거절한다', async () => {
  const fake = fakeSpawn([{ hang: true }])
  const controller = new AbortController()
  const running = createClaudeRunner(fake.spawnFn)(options({ signal: controller.signal }))
  controller.abort()
  await assert.rejects(running, (error) => (error as { code?: string }).code === 'cancelled')
  assert.equal(fake.spawned[0].killed, true)
})

test('대기 시간이 지나면 프로세스를 끝내고 timeout 으로 거절한다', async () => {
  const fake = fakeSpawn([{ hang: true }])
  const running = createClaudeRunner(fake.spawnFn)(options({ timeoutMs: 20 }))
  await assert.rejects(running, (error) => (error as { code?: string }).code === 'timeout')
  assert.equal(fake.spawned[0].killed, true)
})
