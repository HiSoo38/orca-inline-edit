// Tab 자동완성에 보낼 글과, 받은 답을 커서 자리에 넣을 글로 다듬는 순수 함수.
import type { CompletionRequest } from './protocol'
import { unfence } from './prompt'

/** 커서 앞 · 뒤로 보낼 글자 수. 인라인 편집보다 작게 잡는다 — 자동완성은 빨라야 한다. */
export const BEFORE_CHARS = 4_000
export const AFTER_CHARS = 1_500
/** 제안 하나의 최대 줄 수. 길면 읽고 고르기 어렵다. */
export const MAX_LINES = 12
const EMPTY = '<EMPTY>'

export const COMPLETION_SYSTEM_PROMPT = [
  'You are the inline autocompletion engine of a code editor.',
  'Every user message is an independent request. Ignore earlier messages.',
  'The message shows a file with a <CURSOR> marker. Reply with only the text to insert at <CURSOR>.',
  'Usually finish the current line, or write the next few lines when the intent is clear (at most 8 lines).',
  'Never repeat text that is already before or after the cursor. Match the existing indentation and style.',
  `No code fences, no explanation. If nothing useful can be inserted, reply exactly ${EMPTY}.`
].join('\n')

export function buildCompletionPrompt(request: CompletionRequest): string {
  const before = request.before.length > BEFORE_CHARS ? request.before.slice(-BEFORE_CHARS) : request.before
  const after = request.after.length > AFTER_CHARS ? request.after.slice(0, AFTER_CHARS) : request.after
  return [`Language: ${request.language}`, '<<<', `${before}<CURSOR>${after}`, '>>>'].join('\n')
}

const PAIRS: [string, string][] = [
  ['(', ')'],
  ['[', ']'],
  ['{', '}']
]
const QUOTES = ["'", '"', '`']

/** 괄호 짝이 안 맞거나(닫는 쪽이 더 많음) 따옴표 개수가 홀수면 true. */
function hasUnmatchedCloser(text: string): boolean {
  const count = (ch: string) => text.split(ch).length - 1
  return PAIRS.some(([open, close]) => count(close) > count(open)) || QUOTES.some((q) => count(q) % 2 === 1)
}

/**
 * 답 끝이 커서 뒤 글자와 겹치면(예: 답이 `'hi')` 이고 커서 뒤에도 `)`) 겹친 만큼 뗀다.
 * 답 안에서 짝이 안 맞을 때만 뗀다 — `getValue()` 처럼 제 짝이 있는 괄호까지 지우면 코드가 깨진다.
 */
function dropTrailingOverlap(text: string, after: string): string {
  if (!hasUnmatchedCloser(text)) {
    return text
  }
  const nextLine = after.split('\n', 1)[0]
  for (let size = Math.min(text.length, nextLine.length); size > 0; size--) {
    const overlap = nextLine.slice(0, size)
    const trimmed = text.slice(0, text.length - size)
    if (overlap.trim().length > 0 && text.endsWith(overlap) && !hasUnmatchedCloser(trimmed)) {
      return trimmed
    }
  }
  return text
}

export function cleanCompletion(reply: string, request: CompletionRequest): string {
  // 앞 공백은 들여쓰기라 지우면 안 된다. 코드 울타리가 있을 때만 벗긴다.
  const raw = reply.replace(/\r\n/g, '\n')
  let text = raw.trimStart().startsWith('```') ? unfence(raw) : raw
  if (text.trim() === EMPTY || text.trim().length === 0) {
    return ''
  }
  // 모델이 커서가 있는 줄을 처음부터 다시 쓰면(들여쓰기를 빼고 쓰는 경우 포함), 이미 친 부분을 뗀다.
  const linePrefix = request.before.slice(request.before.lastIndexOf('\n') + 1)
  for (const prefix of [linePrefix, linePrefix.trimStart()]) {
    if (prefix.trim().length > 0 && text.startsWith(prefix)) {
      text = text.slice(prefix.length)
      break
    }
  }
  text = dropTrailingOverlap(text.replace(/\s+$/, ''), request.after)
  const lines = text.split('\n')
  if (lines.length > MAX_LINES) {
    text = lines.slice(0, MAX_LINES).join('\n')
  }
  return text
}
