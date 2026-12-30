// 켜 둔 claude 프로세스 하나로 짧은 질문을 이어서 묻는다(Tab 자동완성용).
// claude 를 매번 새로 띄우면 기동만 2초 넘게 걸리지만, stream-json 으로 켜 두면 한 번에 1초 안쪽이다.
// 대화가 쌓이면 느려지고 사용량도 늘어서 maxTurns 마다 새 프로세스로 바꾸고, 한동안 안 쓰면 끈다.
import { spawn, type ChildProcess } from 'node:child_process'
import { tmpdir } from 'node:os'
import { claudeArgs, claudeCandidates, hostError, spawnFailureMessage } from './claude-runner'

export type SessionConfig = {
  claudePath: string
  model: string
  systemPrompt: string
  configDir: string | null
}

export type SessionLimits = {
  maxTurns: number
  idleMs: number
  turnTimeoutMs: number
  /** 연달아 죽으면 이만큼(두 번째 실패부터 두 배씩, 최대 60초) 새로 띄우지 않고 바로 거절한다. */
  backoffMs: number
}

const DEFAULT_LIMITS: SessionLimits = { maxTurns: 20, idleMs: 5 * 60_000, turnTimeoutMs: 30_000, backoffMs: 5_000 }

/** 한 턴이 끝날 때 남기는 기록. 대화가 쌓이며 입력 토큰이 얼마나 느는지 로그로 보려는 것. */
export type TurnInfo = { turn: number; ms: number; inputTokens: number | null; costUsd: number | null }

type SpawnFn = typeof spawn

type Turn = { text: string; resolve: (reply: string) => void; reject: (error: Error) => void }

export const STREAM_ARGS = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose']

export class ClaudeSession {
  private child: ChildProcess | null = null
  private childKey = ''
  private candidateIndex = 0
  private turns = 0
  private buffer = ''
  private current: Turn | null = null
  /** 기다리는 질문은 가장 최근 것 하나만 둔다 — 자동완성은 지난 커서 자리의 답이 쓸모없다. */
  private waiting: Turn | null = null
  private config: SessionConfig | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private turnTimer: ReturnType<typeof setTimeout> | null = null
  private turnStartedAt = 0
  private failures = 0
  private failedUntil = 0
  private lastFailure: Error | null = null
  /** 워커가 orca.log 로 남기도록 붙인다. */
  onTurn: ((info: TurnInfo) => void) | null = null

  constructor(
    private readonly spawnFn: SpawnFn = spawn,
    private readonly limits: SessionLimits = DEFAULT_LIMITS
  ) {}

  /** 첫 질문이 기동 시간까지 기다리지 않게 미리 띄운다. */
  warm(config: SessionConfig): void {
    this.config = config
    if (!this.backingOff() && this.ensureChild()) {
      this.armIdle()
    }
  }

  /**
   * 앞서 기다리던 질문은 빈 답으로 끝낸다. 진행 중인 질문은 끝까지 기다린다(중간에 멈출 방법이 없다).
   * signal 이 취소되면 아직 보내지 않은 질문은 빈 답으로 끝내고 보내지 않는다.
   */
  ask(config: SessionConfig, text: string, signal?: AbortSignal): Promise<string> {
    this.config = config
    if (this.backingOff()) {
      return Promise.reject(this.lastFailure ?? hostError('action_failed', 'claude 를 다시 띄우기 전 잠시 쉬는 중입니다.'))
    }
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        resolve('')
        return
      }
      this.waiting?.resolve('')
      const turn: Turn = { text, resolve, reject }
      this.waiting = turn
      signal?.addEventListener('abort', () => {
        if (this.waiting === turn) {
          this.waiting = null
          resolve('')
        }
      })
      this.pump()
    })
  }

  private backingOff(): boolean {
    return Date.now() < this.failedUntil
  }

  dispose(): void {
    this.waiting?.resolve('')
    this.waiting = null
    this.stop(hostError('cancelled', '자동완성을 멈췄습니다.'))
  }

  private keyOf(config: SessionConfig): string {
    return JSON.stringify([config.claudePath, config.model, config.systemPrompt, config.configDir])
  }

  private pump() {
    if (this.current || !this.waiting || !this.config) {
      return
    }
    if (this.child && this.childKey !== this.keyOf(this.config)) {
      this.stop(null)
    }
    if (!this.ensureChild()) {
      return
    }
    const turn = this.waiting
    this.waiting = null
    this.current = turn
    this.turnStartedAt = Date.now()
    this.clearIdle()
    this.turnTimer = setTimeout(() => {
      // 답이 안 오는 프로세스는 버리고 다음 질문 때 새로 띄운다.
      this.stop(hostError('timeout', `${Math.round(this.limits.turnTimeoutMs / 1000)}초 안에 자동완성 답이 오지 않았습니다.`))
      this.pump()
    }, this.limits.turnTimeoutMs)
    const message = { type: 'user', message: { role: 'user', content: turn.text } }
    this.child?.stdin.write(`${JSON.stringify(message)}\n`)
  }

  /** 프로세스가 있으면 true. 띄우다 그 자리에서 실패하면(Windows 의 .cmd 는 예외를 바로 던진다) false. */
  private ensureChild(): boolean {
    if (this.child) {
      return true
    }
    if (!this.config) {
      return false
    }
    const config = this.config
    const candidates = claudeCandidates(config.claudePath)
    const command = candidates[Math.min(this.candidateIndex, candidates.length - 1)]
    let child: ChildProcess
    try {
      child = this.spawnFn(command, [...claudeArgs(config.model, config.systemPrompt), ...STREAM_ARGS], {
        cwd: tmpdir(),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: config.configDir ? { ...process.env, CLAUDE_CONFIG_DIR: config.configDir } : process.env
      })
    } catch (error) {
      const code = (error as { code?: string }).code
      this.fail(hostError('action_failed', spawnFailureMessage(command, code) ?? String((error as Error).message ?? error)))
      return false
    }
    this.child = child
    this.childKey = this.keyOf(config)
    this.turns = 0
    this.buffer = ''
    let stderr = ''

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (this.child === child) {
        this.onData(chunk)
      }
    })
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-400)
    })
    child.stdin.on('error', () => {
      // 프로세스가 먼저 끝나면 쓰기가 실패한다. 결과는 close 쪽에서 알린다.
    })
    child.on('error', (error) => {
      if (this.child !== child) {
        return
      }
      const notFound = error.code === 'ENOENT'
      if (notFound && this.candidateIndex < candidates.length - 1) {
        // PATH 에 claude 가 없으면 다음 후보로 다시 띄워 같은 질문을 보낸다.
        this.candidateIndex++
        this.retryCurrent()
        return
      }
      this.fail(hostError('action_failed', spawnFailureMessage(command, error.code) ?? error.message))
    })
    child.on('close', (code) => {
      if (this.child === child) {
        this.fail(hostError('action_failed', `claude 가 끝났습니다(종료 코드 ${code}). ${stderr.trim()}`.trim()))
      }
    })
    return true
  }

  private retryCurrent() {
    const turn = this.current
    this.current = null
    this.clearTurnTimer()
    this.child = null
    if (turn && !this.waiting) {
      this.waiting = turn
    } else {
      turn?.resolve('')
    }
    this.pump()
  }

  private onData(chunk: string) {
    this.buffer += chunk
    let newline = this.buffer.indexOf('\n')
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline).trim()
      this.buffer = this.buffer.slice(newline + 1)
      if (line.length > 0) {
        this.onLine(line)
      }
      newline = this.buffer.indexOf('\n')
    }
  }

  private onLine(line: string) {
    let event: {
      type?: string
      result?: unknown
      is_error?: boolean
      total_cost_usd?: number
      usage?: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }
    }
    try {
      event = JSON.parse(line)
    } catch {
      return
    }
    if (event.type !== 'result' || !this.current) {
      return
    }
    const turn = this.current
    this.current = null
    this.clearTurnTimer()
    this.turns++
    const reply = typeof event.result === 'string' ? event.result : ''
    const usage = event.usage
    this.onTurn?.({
      turn: this.turns,
      ms: Date.now() - this.turnStartedAt,
      inputTokens: usage
        ? (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
        : null,
      costUsd: typeof event.total_cost_usd === 'number' ? event.total_cost_usd : null
    })
    if (event.is_error) {
      turn.reject(hostError('action_failed', `claude 오류: ${reply}`.slice(0, 400)))
    } else {
      this.failures = 0
      turn.resolve(reply)
    }
    if (this.turns >= this.limits.maxTurns) {
      this.stop(null)
    } else {
      this.armIdle()
    }
    this.pump()
  }

  /**
   * 프로세스가 스스로 죽었을 때. 기다리던 질문도 같은 이유로 거절한다 — 바로 다시 띄우면 같은 이유로
   * 또 죽기를 되풀이한다. 다음 ask 때 새로 띄운다.
   */
  private fail(error: Error) {
    this.failures++
    this.lastFailure = error
    if (this.failures >= 2) {
      this.failedUntil = Date.now() + Math.min(60_000, this.limits.backoffMs * 2 ** (this.failures - 2))
    }
    this.stop(error)
    const waiting = this.waiting
    this.waiting = null
    waiting?.reject(error)
  }

  /** 프로세스를 끝낸다. error 가 있으면 진행 중인 질문을 그 이유로 거절한다. */
  private stop(error: Error | null) {
    const child = this.child
    this.child = null
    this.clearTurnTimer()
    this.clearIdle()
    child?.kill()
    const turn = this.current
    this.current = null
    if (turn) {
      if (error) {
        turn.reject(error)
      } else {
        turn.resolve('')
      }
    }
  }

  private armIdle() {
    this.clearIdle()
    this.idleTimer = setTimeout(() => this.stop(null), this.limits.idleMs)
  }

  private clearIdle() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  private clearTurnTimer() {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer)
      this.turnTimer = null
    }
  }
}
