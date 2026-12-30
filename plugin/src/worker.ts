// 플러그인 워커. 에디터 화면의 두 가지 요청을 받는다.
//   inlineEdit.run       : Ctrl+K 인라인 편집. claude 를 한 번 띄워 고친 코드만 돌려준다.
//   completion.*         : Tab 자동완성. 켜 둔 claude 세션에 묻는다(src/completion.ts).
// Orca 가 이 파일을 불러올 때 변환하므로 빌드 단계가 없다.
import type { OrcaWorkerApi } from 'orca/worker'
import { claudeConfigDir } from './claude-profile'
import { createClaudeRunner, hostError, type ClaudeRunner } from './claude-runner'
import { ClaudeSession } from './claude-session'
import { registerCompletion, type CompletionSession } from './completion'
import { SYSTEM_PROMPT, buildPrompt, extractCode } from './prompt'
import { readSettings } from './settings'
import './protocol'

/** 테스트는 runner · 설정 폴더 찾기 · 자동완성 세션을 바꿔 끼워 claude 를 실제로 띄우지 않는다. */
export function createActivate(
  runner: ClaudeRunner,
  resolveConfigDir: (setting: string) => string | null = claudeConfigDir,
  completion: CompletionSession = completionSession
) {
  return function activate(orca: OrcaWorkerApi): void {
    registerCompletion(orca, completion, resolveConfigDir)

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

const completionSession = new ClaudeSession()

export default createActivate(createClaudeRunner())

/** Orca 가 워커를 멈추기 전에 부른다. 켜 둔 claude 프로세스를 끈다. */
export function deactivate(): void {
  completionSession.dispose()
}
