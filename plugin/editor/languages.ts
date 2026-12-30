// 매니페스트의 customEditors 하나가 언어 묶음 하나다(editor/entries/*.ts). 묶음마다 문법 강조와
// Claude 에게 알려 줄 언어 이름을 둔다. 프레임은 열린 파일 이름을 받지 못해서, 묶음으로 언어를 정한다.
import { css, html, java, javascript, json, markdown, python, sql, xml, yaml } from '../vendor/languages.js'
import type { Extension } from '@codemirror/state'

export type LanguageId = 'web' | 'java' | 'python' | 'css' | 'html' | 'json' | 'sql' | 'markdown' | 'xml' | 'yaml' | 'plain'

type LanguageSpec = { label: string; extension: () => Extension }

export const LANGUAGES: Record<LanguageId, LanguageSpec> = {
  web: { label: 'TypeScript / JavaScript (JSX, Vue, Svelte 포함)', extension: () => javascript({ typescript: true, jsx: true }) },
  java: { label: 'Java 계열 또는 C 계열 (Kotlin, C#, C/C++, Go, Rust 등 — 주변 코드로 판단)', extension: () => java() },
  python: { label: 'Python', extension: () => python() },
  css: { label: 'CSS / SCSS / Less', extension: () => css() },
  html: { label: 'HTML 계열 템플릿', extension: () => html() },
  json: { label: 'JSON', extension: () => json() },
  sql: { label: 'SQL', extension: () => sql() },
  markdown: { label: 'Markdown', extension: () => markdown() },
  xml: { label: 'XML', extension: () => xml() },
  yaml: { label: 'YAML', extension: () => yaml() },
  plain: { label: '설정 · 스크립트 파일 (주변 내용으로 형식 판단)', extension: () => [] }
}
