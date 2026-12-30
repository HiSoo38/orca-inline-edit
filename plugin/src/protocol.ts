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

/** Tab 자동완성 요청 한 건. before 와 after 사이(커서 자리)에 넣을 글을 받는다. */
export type CompletionRequest = { language: string; before: string; after: string }

declare module 'orca' {
  interface PluginRequests {
    'inlineEdit.run': {
      input: EditRequest
      output: { code: string }
    }
    /** 자동완성 제안. 빈 문자열이면 제안이 없다. */
    'completion.suggest': {
      input: CompletionRequest
      output: { text: string }
    }
    /** 에디터가 열릴 때 claude 를 미리 띄워 첫 제안이 기동 시간을 기다리지 않게 한다. */
    'completion.warm': {
      output: { warmed: boolean }
    }
  }
}
