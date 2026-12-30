// Tab 자동완성 요청 처리. 켜 둔 claude 세션(ClaudeSession)에 커서 앞뒤 코드를 보내 넣을 글을 받는다.
import type { OrcaWorkerApi } from 'orca/worker'
import type { SessionConfig, TurnInfo } from './claude-session'
import { COMPLETION_SYSTEM_PROMPT, buildCompletionPrompt, cleanCompletion } from './completion-prompt'
import { readSettings } from './settings'
import './protocol'

/** 워커가 쓰는 세션 기능. 테스트는 가짜로 바꿔 끼운다. */
export type CompletionSession = {
  warm(config: SessionConfig): void
  ask(config: SessionConfig, text: string, signal?: AbortSignal): Promise<string>
  dispose(): void
  onTurn: ((info: TurnInfo) => void) | null
}

export function registerCompletion(
  orca: OrcaWorkerApi,
  session: CompletionSession,
  resolveConfigDir: (setting: string) => string | null
): void {
  const sessionConfig = async (): Promise<SessionConfig> => {
    const settings = await readSettings(orca)
    return {
      claudePath: settings.claudePath,
      model: settings.completionModel,
      systemPrompt: COMPLETION_SYSTEM_PROMPT,
      configDir: resolveConfigDir(settings.claudeConfigDir)
    }
  }

  session.onTurn = (info) =>
    orca.log(`completion turn ${info.turn} ${info.ms}ms input=${info.inputTokens ?? '?'}tok cost=${info.costUsd ?? '?'}`)

  orca.panels.handle('completion.warm', async () => {
    session.warm(await sessionConfig())
    return { warmed: true }
  })

  // 화면이 기다리기를 그만두면(시간 초과 · 커서 이동) context.signal 이 취소되어 아직 안 보낸 질문은 버려진다.
  orca.panels.handle('completion.suggest', async (input, context) => {
    try {
      const reply = await session.ask(await sessionConfig(), buildCompletionPrompt(input), context.signal)
      return { text: cleanCompletion(reply, input) }
    } catch (error) {
      orca.log(`completion failed: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  })
}
