# Inline Edit — Orca 용 Ctrl+K 인라인 편집 · Tab 자동완성

Cursor 의 Ctrl+K 처럼, 코드를 고르고 지시를 쓰면 Claude 가 **그 자리에서** 고쳐 준다. 바뀐 부분은
초록(새 코드) · 빨간 취소선(원래 코드)으로 보이고, 수락하거나 거절한다. AI 는 PC 에 설치된 `claude` CLI 를
쓰므로 Claude 구독 안에서 돈다(API 키 불필요).

## 쓰는 법

1. Orca 에서 코드 파일을 연다. 에디터 위 보기 전환(Source 옆)에서 **AI 편집** 을 고른다.
   Orca 기본 에디터는 플러그인이 손댈 수 없어서, 이 플러그인은 자기 에디터를 따로 띄운다.
2. 고칠 코드를 고르고 **Ctrl+K**(안 먹으면 **Ctrl+I**). 아무것도 안 고르면 커서 자리에 새 코드를 넣는다.
3. 지시를 쓰고 **Enter**. 답을 기다리는 동안 **Esc** 로 취소할 수 있다.
4. 결과를 보고 **Ctrl+Enter** 수락 / **Esc** 거절. 더 고칠 점을 입력하고 Enter 하면 이어서 고친다.
5. 저장은 평소처럼 Ctrl+S. 수락한 뒤에도 Ctrl+Z 로 되돌릴 수 있다.

**Tab 자동완성** — 타이핑을 잠깐(기본 0.4초) 멈추면 커서 뒤에 회색 제안이 뜬다. **Tab** 넣기 / **Esc** 버리기 /
그대로 치면 제안과 같은 글자만큼 줄어든다. **Alt+\\** 로 바로 요청(「자동완성 사용」을 꺼도 이건 된다).
줄 끝(또는 닫는 괄호 앞)에서, 글자 · Enter 를 쳤을 때만 묻는다(지우기 · 붙여넣기 뒤에는 안 묻는다).
워커가 claude 를 켜 둔 채 이어서 묻기 때문에 첫 제안(기동 약 9초) 뒤로는 1초 안팎이다. 20번 묻거나 5분 쉬면
프로세스를 새로 바꾼다.

설정(Orca 설정 → 플러그인 → Inline Edit): 모델(sonnet · haiku · opus), Tab 자동완성 사용 · 모델(haiku 기본) · 대기 시간, claude 설정 폴더(비우면 Orca 가 쓰는 claude
로그인 프로필을 자동으로 씀), claude 실행 파일 경로(npm 설치면 `.cmd` 말고
`claude.exe`), 응답 대기 시간(최대 110초 — Orca 가 플러그인 요청을 120초에 끊는다).

## 알아 둘 것

- 수락 전이라도 AI 코드는 이미 문서에 들어가 있다. 이 상태에서 Ctrl+S 하면 그대로 저장된다(Cursor 와 같다).
  탭을 닫았다 열면 수락/거절 표시는 사라지지만, 이 에디터 안에서는 Ctrl+Z 로 되돌릴 수 있다.
- Tab 자동완성은 타이핑을 멈출 때마다 Claude 를 부른다. 구독 사용량이 신경 쓰이면 설정에서 끄거나 대기 시간을 늘린다.
  턴마다 걸린 시간 · 입력 토큰은 `orca plugin logs local.inline-edit` 에 `completion turn …` 으로 남는다.
  claude 가 연달아 죽으면(로그인 만료 등) 5초부터 최대 60초까지 쉬었다가 다시 띄운다.
- claude 는 도구 · MCP · 사용자 설정(전역 CLAUDE.md 포함)을 끄고 부른다. 그래서 개인 규칙이 답에 섞이지 않는다.
- 고른 코드 앞뒤로 각 12,000자까지 같이 보낸다. `.env` 처럼 비밀값이 든 파일은 대상에서 뺐다.
- 문법 강조는 언어 묶음 단위다. Kotlin · Go · Rust · C# 등은 Java 문법으로, Vue · Svelte 는 JS 문법으로 칠해져서
  색이 조금 틀릴 수 있다. AI 편집 품질과는 무관하다.

## 구조

| 위치 | 하는 일 |
| --- | --- |
| `orca-plugin.json` | 언어 묶음별 커스텀 에디터 11개, 설정 7개 |
| `editor/main.ts` | CodeMirror 에디터를 띄우고 Orca 문서와 내용을 맞춘다 |
| `editor/completion/` | Tab 자동완성: 요청 시점 · 키(`index.ts`), 회색 제안 상태 · 표시(`ghost.ts`) |
| `editor/inline-edit/` | Ctrl+K 패널 · 수락/거절(`index.ts`), 편집 상태와 화면 장식(`session.ts`), 커서 자리 줄 맞춤(`insertion.ts`) |
| `editor/entries/*.ts` | 커스텀 에디터 하나 = 진입점 하나. 언어만 정한다(프레임은 파일 이름을 못 받는다) |
| `editor/languages.ts` · `theme.ts` | 언어 묶음별 문법 강조, Orca 밝은/어두운 모드 색 |
| `src/worker.ts` | 에디터 요청을 받는 입구. 인라인 편집은 여기서, 자동완성은 `completion.ts` 로 |
| `src/completion.ts` · `completion-prompt.ts` | 자동완성 요청 처리, 보낼 글 · 받은 제안 다듬기 |
| `src/claude-session.ts` | 켜 둔 claude(stream-json) 하나로 이어 묻기. 최신 질문만 대기, 횟수 · 유휴 시간마다 교체 |
| `src/claude-profile.ts` · `settings.ts` | Orca 의 claude 로그인 프로필 찾기, 플러그인 설정 읽기 |
| `src/claude-runner.ts` | `claude -p` 실행(도구 · MCP · 사용자 설정 끔, 세션 안 남김, 프롬프트는 stdin) |
| `src/prompt.ts` | 보낼 글 만들기 · 답에서 코드 꺼내기 |
| `vendor/` | CodeMirror 를 묶은 파일. **손으로 고치지 않는다** — `../vendor-build` 에서 다시 만든다 |

## 개발

```sh
orca plugin validate .
orca plugin check .
orca plugin test .
# 타입 검사 (typescript 는 vendor-build 에 있다)
cd ../vendor-build && npx tsc --noEmit -p ../plugin
# CodeMirror 를 바꾸거나 더 내보낼 때
cd ../vendor-build && npm install && node build.mjs
```

Orca 에 올리기: `orca plugin dev load .` 가 접근 권한과 지문(fingerprint)을 보여 주면,
그 지문으로 `orca plugin dev load . --approve <지문>`. 로그는 `orca plugin logs local.inline-edit`.
