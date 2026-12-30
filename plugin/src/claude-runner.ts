// claude CLI 를 한 번 실행해 답 글을 받는다. 사용자의 Claude 구독으로 돈다(API 키 불필요).
// 도구 · MCP · 사용자 설정(전역 CLAUDE.md · 훅 포함)을 끄고 세션도 남기지 않는다 — 코드 글만 받으면 되는
// 일이라, 사용자 규칙이 답 형식을 흔들지 않고 시작도 빠르다(설정을 읽으면 약 2배 느리다).
import { spawn, type ChildProcess } from 'node:child_process'
import { homedir, platform, tmpdir } from 'node:os'
import { join } from 'node:path'

export type RunOptions = {
  claudePath: string
  model: string
  systemPrompt: string
  prompt: string
  timeoutMs: number
  signal: AbortSignal
  /** claude 가 읽을 로그인 · 설정 폴더. null 이면 claude 기본(~/.claude). */
  configDir: string | null
}

export type ClaudeRunner = (options: RunOptions) => Promise<string>

type SpawnFn = typeof spawn

/** 에러에 Orca 호스트 에러 코드를 붙인다 — 에디터 화면이 code 로 「취소」와 「실패」를 가른다. */
export function hostError(
  code: 'cancelled' | 'timeout' | 'action_failed' | 'invalid_params',
  message: string
): Error {
  return Object.assign(new Error(message), { code })
}

export function claudeArgs(model: string, systemPrompt: string): string[] {
  return [
    '-p',
    '--model',
    model,
    '--tools',
    '',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--setting-sources',
    '',
    '--system-prompt',
    systemPrompt
  ]
}

/**
 * 설정이 기본값 `claude` 인데 Orca 워커의 PATH 에 claude 가 없을 때를 대비해, 공식 설치 위치를
 * 다음 후보로 둔다.
 */
export function claudeCandidates(claudePath: string): string[] {
  if (claudePath !== 'claude') {
    return [claudePath]
  }
  const installed = join(homedir(), '.local', 'bin', platform() === 'win32' ? 'claude.exe' : 'claude')
  return ['claude', installed]
}

/**
 * claude 를 띄우지 못했을 때의 안내. ENOENT 는 경로가 없음, EINVAL 은 Node 가 .cmd · .bat 를 셸 없이
 * 못 띄움. 그 밖이면 null(원래 오류를 그대로 쓴다).
 */
export function spawnFailureMessage(command: string, errorCode: string | undefined): string | null {
  if (errorCode === 'ENOENT') {
    return `claude CLI 를 찾지 못했습니다(${command}). 플러그인 설정 「claude 실행 파일」에 경로를 넣어 주세요.`
  }
  if (errorCode === 'EINVAL') {
    return `claude 를 실행하지 못했습니다(${command}). .cmd 가 아니라 claude.exe 경로를 넣어 주세요.`
  }
  return null
}

function tail(text: string): string {
  const trimmed = text.trim()
  return trimmed.length > 400 ? `…${trimmed.slice(-400)}` : trimmed
}

function runOnce(spawnFn: SpawnFn, command: string, options: RunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(hostError('cancelled', '요청을 취소했습니다.'))
      return
    }
    let child: ChildProcess
    try {
      child = spawnFn(command, claudeArgs(options.model, options.systemPrompt), {
        cwd: tmpdir(),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: options.configDir ? { ...process.env, CLAUDE_CONFIG_DIR: options.configDir } : process.env
      })
    } catch (error) {
      reject(error)
      return
    }

    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (action: () => void) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      options.signal.removeEventListener('abort', onAbort)
      action()
    }
    const onAbort = () => {
      child.kill()
      finish(() => reject(hostError('cancelled', '요청을 취소했습니다.')))
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(() =>
        reject(hostError('timeout', `${Math.round(options.timeoutMs / 1000)}초 안에 답이 오지 않았습니다.`))
      )
    }, options.timeoutMs)

    options.signal.addEventListener('abort', onAbort)

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => finish(() => reject(error)))
    child.on('close', (code) => {
      if (code === 0) {
        finish(() => resolve(stdout))
        return
      }
      const detail = tail(stderr) || tail(stdout) || `종료 코드 ${code}`
      finish(() => reject(hostError('action_failed', `claude 실행 실패: ${detail}`)))
    })
    child.stdin.on('error', () => {
      // claude 가 입력을 다 읽기 전에 끝나면 stdin 쓰기가 실패한다. 결과는 close 쪽에서 알린다.
    })
    child.stdin.end(options.prompt, 'utf8')
  })
}

/** 프롬프트는 명령줄이 아니라 stdin 으로 넘긴다 — Windows 명령줄 길이 제한(약 32K)에 걸리지 않게. */
export function createClaudeRunner(spawnFn: SpawnFn = spawn): ClaudeRunner {
  return async (options) => {
    const candidates = claudeCandidates(options.claudePath)
    for (const [index, command] of candidates.entries()) {
      try {
        return await runOnce(spawnFn, command, options)
      } catch (error) {
        const errorCode = (error as { code?: string }).code
        const notFound = errorCode === 'ENOENT'
        if (notFound && index < candidates.length - 1) {
          continue
        }
        const message = spawnFailureMessage(command, errorCode)
        throw message ? hostError('action_failed', message) : error
      }
    }
    throw hostError('action_failed', 'claude CLI 를 실행하지 못했습니다.')
  }
}
