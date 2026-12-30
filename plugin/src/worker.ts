// 플러그인 워커. 에디터 화면이 inlineEdit.run 을 요청하면 설정을 읽어 claude CLI 를 부르고,
// 답에서 꺼낸 코드만 돌려준다. Orca 가 이 파일을 불러올 때 변환하므로 빌드 단계가 없다.
import type { OrcaWorkerApi } from 'orca/worker'
import { claudeConfigDir } from './claude-profile'
import { createClaudeRunner, hostError, type ClaudeRunner } from './claude-runner'
import { SYSTEM_PROMPT, buildPrompt, extractCode } from './prompt'
import './protocol'

// timeoutSeconds 상한은 매니페스트 설정의 maximum 과 같다. 에디터 → 워커 요청은 Orca 가 120초에 끊으므로,
// claude 쪽 시간 제한이 먼저 끝나야 원인이 분명한 안내가 나간다.
const DEFAULTS = { model: 'sonnet', claudePath: 'claude', claudeConfigDir: '', timeoutSeconds: 90 }
const MAX_TIMEOUT_SECONDS = 110

async function readSettings(orca: OrcaWorkerApi) {
  const settings = await orca.settings.get()
  const pick = <T>(value: unknown, fallback: T, valid: (v: unknown) => boolean): T =>
    valid(value) ? (value as T) : fallback
  const nonEmpty = (v: unknown) => typeof v === 'string' && v.trim().length > 0
  return {
    model: pick(settings.model, DEFAULTS.model, nonEmpty),
    claudePath: pick(settings.claudePath, DEFAULTS.claudePath, nonEmpty),
    claudeConfigDir: pick(settings.claudeConfigDir, DEFAULTS.claudeConfigDir, (v) => typeof v === 'string'),
    timeoutSeconds: Math.min(
      MAX_TIMEOUT_SECONDS,
      pick(settings.timeoutSeconds, DEFAULTS.timeoutSeconds, (v) => typeof v === 'number' && v > 0)
    )
  }
}

/** 테스트는 runner 와 설정 폴더 찾기를 바꿔 끼워 claude 를 실제로 띄우지 않는다. */
export function createActivate(runner: ClaudeRunner, resolveConfigDir: (setting: string) => string | null = claudeConfigDir) {
  return function activate(orca: OrcaWorkerApi): void {
    orca.panels.handle('inlineEdit.run', async (input, context) => {
      if (input.instruction.trim().length === 0) {
        throw hostError('invalid_params', '지시를 입력해 주세요.')
      }
      const settings = await readSettings(orca)
      const startedAt = Date.now()
      const reply = await runner({
        claudePath: settings.claudePath,
        model: settings.model,
        systemPrompt: SYSTEM_PROMPT,
        prompt: buildPrompt(input),
        timeoutMs: settings.timeoutSeconds * 1000,
        signal: context.signal,
        configDir: resolveConfigDir(settings.claudeConfigDir)
      })
      const code = extractCode(reply, input.selection)
      orca.log(`inlineEdit.run ${input.language} ${settings.model} ${Date.now() - startedAt}ms`)
      // 고른 코드를 지우라는 지시면 빈 답이 맞다. 커서 자리에 넣을 코드가 비었을 때만 거절한다.
      if (code.trim().length === 0 && input.selection.length === 0) {
        throw hostError('action_failed', 'Claude 가 넣을 코드를 만들지 못했습니다. 지시를 바꿔 다시 시도해 주세요.')
      }
      return { code }
    })
  }
}

export default createActivate(createClaudeRunner())
