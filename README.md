# orca-inline-edit

Orca 에서 Cursor 처럼 코드를 고르고 Ctrl+K 로 Claude 에게 고치게 하는 플러그인.

| 폴더 | 내용 |
| --- | --- |
| [`plugin/`](plugin/README.md) | Orca 플러그인 본체. 쓰는 법 · 구조 · 개발 명령은 그 README |
| `vendor-build/` | CodeMirror 를 `plugin/vendor/` 로 묶는 도구(`npm install && node build.mjs`). 타입 검사용 typescript 도 여기 있다 |

Orca 에 올리기: `orca plugin dev load plugin` → 안내된 지문으로 `--approve <지문>`.
