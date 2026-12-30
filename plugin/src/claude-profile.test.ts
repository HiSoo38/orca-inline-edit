import { assert, test } from 'orca/testing'
import { orcaDataDir, resolveClaudeConfigDir, type ProfileEnv } from './claude-profile'

const WIN = { platform: 'win32', homedir: 'C:\\Users\\me', env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' } }

function profileEnv(overrides: Partial<ProfileEnv> = {}): ProfileEnv {
  return { setting: '', readFile: () => null, ...WIN, ...overrides }
}

test('설정값이 있으면 그 폴더를 쓴다', () => {
  assert.equal(resolveClaudeConfigDir(profileEnv({ setting: '  D:\\claude  ', readFile: () => 'C:\\x' })), 'D:\\claude')
})

test('워커가 CLAUDE_CONFIG_DIR 을 받았으면 그걸 쓴다', () => {
  const env = { ...WIN.env, CLAUDE_CONFIG_DIR: 'C:\\given' }
  assert.equal(resolveClaudeConfigDir(profileEnv({ env, readFile: () => 'C:\\x' })), 'C:\\given')
})

test('없으면 Orca 가 고른 프로필(selected-host)을 읽는다', () => {
  const read: string[] = []
  const readFile = (path: string) => {
    read.push(path)
    return 'C:\\Users\\me\\AppData\\Roaming\\orca\\claude-profiles\\p1\\home\r\n'
  }
  assert.equal(resolveClaudeConfigDir(profileEnv({ readFile })), 'C:\\Users\\me\\AppData\\Roaming\\orca\\claude-profiles\\p1\\home')
  assert.match(read[0], /orca[\\/]claude-profiles[\\/]selected-host$/)
})

test('절대 경로가 아닌 값은 건너뛴다', () => {
  assert.equal(resolveClaudeConfigDir(profileEnv({ setting: 'claude-home', readFile: () => 'profile-id' })), null)
})

test('APPDATA 가 빈 문자열이면 홈 폴더 기준으로 찾는다', () => {
  assert.match(orcaDataDir({ platform: 'win32', homedir: 'C:\\Users\\me', env: { APPDATA: '' } }), /AppData[\\/]Roaming[\\/]orca$/)
})

test('프로필 파일도 없으면 null(claude 기본 ~/.claude)', () => {
  assert.equal(resolveClaudeConfigDir(profileEnv()), null)
})

test('macOS · Linux 의 Orca 데이터 폴더', () => {
  assert.match(orcaDataDir({ platform: 'darwin', homedir: '/Users/me', env: {} }), /Library[\\/]Application Support[\\/]orca$/)
  assert.match(orcaDataDir({ platform: 'linux', homedir: '/home/me', env: {} }), /\.config[\\/]orca$/)
})
