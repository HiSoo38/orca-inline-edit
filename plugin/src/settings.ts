// 플러그인 설정 읽기. 매니페스트 contributes.settings 와 같은 키 · 기본값을 쓴다.
import type { OrcaWorkerApi } from 'orca/worker'

// timeoutSeconds 상한은 매니페스트 설정의 maximum 과 같다. 에디터 → 워커 요청은 Orca 가 120초에 끊으므로,
// claude 쪽 시간 제한이 먼저 끝나야 원인이 분명한 안내가 나간다.
export const DEFAULTS = {
  model: 'sonnet',
  completionModel: 'haiku',
  claudePath: 'claude',
  claudeConfigDir: '',
  timeoutSeconds: 90
}
const MAX_TIMEOUT_SECONDS = 110

export type Settings = typeof DEFAULTS

export async function readSettings(orca: Pick<OrcaWorkerApi, 'settings'>): Promise<Settings> {
  const settings = await orca.settings.get()
  const pick = <T>(value: unknown, fallback: T, valid: (v: unknown) => boolean): T =>
    valid(value) ? (value as T) : fallback
  const nonEmpty = (v: unknown) => typeof v === 'string' && v.trim().length > 0
  return {
    model: pick(settings.model, DEFAULTS.model, nonEmpty),
    completionModel: pick(settings.completionModel, DEFAULTS.completionModel, nonEmpty),
    claudePath: pick(settings.claudePath, DEFAULTS.claudePath, nonEmpty),
    claudeConfigDir: pick(settings.claudeConfigDir, DEFAULTS.claudeConfigDir, (v) => typeof v === 'string'),
    timeoutSeconds: Math.min(
      MAX_TIMEOUT_SECONDS,
      pick(settings.timeoutSeconds, DEFAULTS.timeoutSeconds, (v) => typeof v === 'number' && v > 0)
    )
  }
}
