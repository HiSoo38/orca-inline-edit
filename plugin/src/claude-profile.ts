// claude 가 읽을 로그인 · 설정 폴더(CLAUDE_CONFIG_DIR)를 고른다.
// Orca 는 claude 계정을 자기 프로필 폴더(<Orca 데이터>/claude-profiles/<id>/home)에 두고, 지금 고른
// 프로필 경로를 claude-profiles/selected-host 파일에 적어 둔다. 플러그인 워커에는 이 경로가 환경 변수로
// 오지 않아서, 그대로 두면 claude 가 ~/.claude 의 (보통 오래된) 로그인을 읽는다.
import { readFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { isAbsolute, join } from 'node:path'

export type ProfileEnv = {
  /** 플러그인 설정 「claude 설정 폴더」. 비어 있으면 자동으로 찾는다. */
  setting: string
  env: Record<string, string | undefined>
  platform: string
  homedir: string
  readFile: (path: string) => string | null
}

/** Orca 의 앱 데이터 폴더. Electron 의 userData 위치와 같다. */
export function orcaDataDir(profileEnv: Pick<ProfileEnv, 'env' | 'platform' | 'homedir'>): string {
  if (profileEnv.platform === 'win32') {
    return join(profileEnv.env.APPDATA || join(profileEnv.homedir, 'AppData', 'Roaming'), 'orca')
  }
  if (profileEnv.platform === 'darwin') {
    return join(profileEnv.homedir, 'Library', 'Application Support', 'orca')
  }
  return join(profileEnv.env.XDG_CONFIG_HOME || join(profileEnv.homedir, '.config'), 'orca')
}

/**
 * 순서: 설정값 → 워커가 이미 받은 CLAUDE_CONFIG_DIR → Orca 가 고른 프로필 → 없음(claude 기본 ~/.claude).
 * 절대 경로만 받는다 — 상대 경로는 claude 실행 위치(임시 폴더) 기준으로 풀려 빈 설정 폴더가 새로 생긴다.
 */
export function resolveClaudeConfigDir(profileEnv: ProfileEnv): string | null {
  const selectedHost = () =>
    profileEnv.readFile(join(orcaDataDir(profileEnv), 'claude-profiles', 'selected-host'))
  const candidates = [() => profileEnv.setting, () => profileEnv.env.CLAUDE_CONFIG_DIR, selectedHost]
  for (const read of candidates) {
    const value = read()?.trim()
    if (value && isAbsolute(value)) {
      return value
    }
  }
  return null
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

export function claudeConfigDir(setting: string): string | null {
  return resolveClaudeConfigDir({
    setting,
    env: process.env,
    platform: platform(),
    homedir: homedir(),
    readFile: readText
  })
}
