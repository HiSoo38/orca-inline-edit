// Claude 에게 보낼 글을 만들고, 받은 답에서 코드만 꺼낸다. 프로세스 · Orca 와 무관한 순수 함수라
// 테스트에서 그대로 부른다. trimContext 는 에디터 화면도 요청 전에 쓴다(큰 파일을 통째로 보내지 않게).
import type { EditRequest } from './protocol'

/** 선택 영역 앞뒤로 함께 보낼 주변 코드의 최대 글자 수. 큰 파일에서도 응답이 느려지지 않게 자른다. */
export const CONTEXT_CHARS = 12_000

export const SYSTEM_PROMPT = [
  'You are the inline code editing engine of a code editor.',
  'The user selected part of a file (SELECTION) and wrote an instruction.',
  'Rewrite only the SELECTION so the instruction is fulfilled. Keep the surrounding code working.',
  'When the SELECTION is empty, write the code to insert at the cursor position.',
  'Match the indentation, quote style and naming conventions of the surrounding code.',
  'Reply with exactly one fenced code block that contains only the replacement code.',
  'Never repeat the code before or after the selection. No explanation before or after the block.'
].join('\n')

/** before 는 끝쪽, after 는 앞쪽을 남긴다 — 선택 영역에 가까운 코드가 가장 중요하다. */
export function trimContext(before: string, after: string): { before: string; after: string } {
  return {
    before: before.length > CONTEXT_CHARS ? before.slice(before.length - CONTEXT_CHARS) : before,
    after: after.length > CONTEXT_CHARS ? after.slice(0, CONTEXT_CHARS) : after
  }
}

export function buildPrompt(request: EditRequest): string {
  const { before, after } = trimContext(request.before, request.after)
  const target = request.selection.length > 0 ? 'SELECTION' : 'CURSOR (empty selection)'
  return [
    `Language: ${request.language}`,
    `Instruction: ${request.instruction}`,
    '',
    'CODE BEFORE SELECTION:',
    '<<<',
    before,
    '>>>',
    '',
    `${target}:`,
    '<<<',
    request.selection,
    '>>>',
    '',
    'CODE AFTER SELECTION:',
    '<<<',
    after,
    '>>>'
  ].join('\n')
}

const FENCE = /```[^\n]*\n([\s\S]*?)\n?```/
const MARKDOWN_FENCE = /^```(markdown|md|mdx)\s*$/i

/**
 * 답 전체가 코드 블록 하나로 감싸진 경우 바깥 울타리만 벗긴다. 안쪽에 ``` 줄이 또 있으면
 * 바깥이 ```markdown 일 때만 중첩으로 본다 — 아니면 블록이 여러 개 온 답이라 첫 블록을 쓴다.
 * 앞뒤에 설명이 붙은 답도 첫 블록을 쓴다.
 */
export function unfence(reply: string): string {
  const trimmed = reply.replace(/\r\n/g, '\n').trim()
  const firstBreak = trimmed.indexOf('\n')
  if (trimmed.startsWith('```') && trimmed.endsWith('```') && firstBreak !== -1) {
    const inner = trimmed.slice(firstBreak + 1, trimmed.length - 3).replace(/\n$/, '')
    const hasInnerFence = /^```/m.test(inner)
    if (!hasInnerFence || MARKDOWN_FENCE.test(trimmed.slice(0, firstBreak))) {
      return inner
    }
  }
  const match = FENCE.exec(trimmed)
  return match ? match[1] : trimmed
}

/**
 * 답에서 코드만 꺼낸다. 블록이 없으면 답 전체를 코드로 본다.
 * 원래 선택 영역이 줄바꿈으로 끝났으면 결과도 줄바꿈으로 끝나게 맞춘다 — 안 그러면 다음 줄이 붙는다.
 */
export function extractCode(reply: string, selection: string): string {
  let code = unfence(reply)
  if (code.trim().length === 0) {
    // 지우라는 지시의 답이다. 줄바꿈을 붙이면 빈 줄이 남는다.
    return ''
  }
  const wantsNewline = selection.endsWith('\n')
  if (wantsNewline && !code.endsWith('\n')) {
    code += '\n'
  } else if (!wantsNewline && selection.length > 0 && code.endsWith('\n')) {
    code = code.replace(/\n+$/, '')
  }
  return code
}
