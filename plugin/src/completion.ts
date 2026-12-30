// Tab 자동완성 요청 처리. 켜 둔 claude 세션(ClaudeSession)에 커서 앞뒤 코드를 보내 넣을 글을 받는다.
import type { OrcaWorkerApi } from 'orca/worker'
import type { SessionConfig } from './claude-session'
import { COMPLETION_SYSTEM_PROMPT, buildCompletionPrompt, cleanCompletion } from './completion-prompt'
import { readSettings } from './settings'
import './protocol'

/** 워커가 쓰는 세션 기능. 테스트는 가짜로 바꿔 끼운다. */
export type CompletionSession = {
  warm(config: SessionConfig): void
  ask(config: SessionConfig, text: string): Promise<string>
  dispose(): void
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

  orca.panels.handle('completion.warm', async () => {
    session.warm(await sessionConfig())
    return { warmed: true }
  })

  orca.panels.handle('completion.suggest', async (input) => {
    const reply = await session.ask(await sessionConfig(), buildCompletionPrompt(input))
    return { text: cleanCompletion(reply, input) }
  })
}
