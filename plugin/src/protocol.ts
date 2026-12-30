// 에디터 화면(editor/) ↔ 워커(src/worker.ts) 사이의 요청 계약. 양쪽이 이 선언 하나를 같이 읽는다.

/**
 * 인라인 편집 요청 한 건. selection 을 instruction 대로 고친 코드를 받는다.
 * selection 이 빈 문자열이면 커서 자리(before 와 after 사이)에 넣을 코드를 만든다.
 */
export type EditRequest = {
  language: string
  instruction: string
  before: string
  selection: string
  after: string
}

declare module 'orca' {
  interface PluginRequests {
    'inlineEdit.run': {
      input: EditRequest
      output: { code: string }
    }
  }
}
