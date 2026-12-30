// 커서 자리에 코드를 넣을 때의 줄 맞춤. CodeMirror 와 무관한 순수 함수라 Node 테스트에서 그대로 부른다.

/**
 * 커서 자리에 넣는 코드가 그 줄의 글자와 붙지 않게 줄바꿈을 더한다. 커서 앞에 글자가 있으면 다음 줄에서
 * 시작하고, 커서 뒤에 글자가 있으면 그 글자를 다음 줄로 민다.
 */
export function padInsertion(code: string, lineBefore: string, lineAfter: string): string {
  if (code.length === 0) {
    return code
  }
  let padded = code.replace(/\n+$/, '')
  if (lineBefore.trim() !== '') {
    padded = `\n${padded}`
  }
  if (lineAfter.trim() !== '') {
    padded = `${padded}\n`
  }
  return padded
}
