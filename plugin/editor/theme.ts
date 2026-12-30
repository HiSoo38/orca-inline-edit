// 에디터 색 · 글꼴. 바탕 · 글자색은 Orca 가 프레임에 넣어 주는 --orca-* 변수를 따르고,
// 문법 강조 색은 Orca 의 밝은/어두운 모드(<html> 의 dark 클래스)에 맞춰 고른다.
import { EditorView, HighlightStyle, syntaxHighlighting, tags as t } from '../vendor/core.js'
import type { Extension } from '@codemirror/state'

const dark = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword], color: '#ff7b72' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#a5d6ff' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#79c0ff' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#d2a8ff' },
  { tag: [t.typeName, t.className, t.namespace], color: '#ffa657' },
  { tag: [t.propertyName, t.attributeName], color: '#79c0ff' },
  { tag: [t.tagName], color: '#7ee787' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#8b949e', fontStyle: 'italic' },
  { tag: [t.heading], color: '#79c0ff', fontWeight: 'bold' },
  { tag: [t.link, t.url], color: '#a5d6ff', textDecoration: 'underline' },
  { tag: [t.invalid], color: '#f85149' }
])

const light = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword], color: '#cf222e' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#0a3069' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#0550ae' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#8250df' },
  { tag: [t.typeName, t.className, t.namespace], color: '#953800' },
  { tag: [t.propertyName, t.attributeName], color: '#0550ae' },
  { tag: [t.tagName], color: '#116329' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#6e7781', fontStyle: 'italic' },
  { tag: [t.heading], color: '#0550ae', fontWeight: 'bold' },
  { tag: [t.link, t.url], color: '#0a3069', textDecoration: 'underline' },
  { tag: [t.invalid], color: '#cf222e' }
])

/** Orca 파일 에디터 설정 중 이 에디터가 따르는 것(글꼴 · 크기 · 줄 높이 · 자동 줄바꿈). */
export type Typography = { cssFontFamily: string; fontSize: number; lineHeight: number; wordWrap: 'on' | 'off' }

export function isDarkMode(): boolean {
  return document.documentElement.classList.contains('dark')
}

export function editorTheme(isDark: boolean, typography: Typography | null): Extension {
  const fontFamily = typography?.cssFontFamily || 'ui-monospace, SFMono-Regular, Consolas, monospace'
  const fontSize = `${typography?.fontSize ?? 13}px`
  const lineHeight = typography && typography.lineHeight > 0 ? `${typography.lineHeight}px` : '1.5'
  return [
    EditorView.theme(
      {
        '&': {
          height: '100vh',
          color: 'var(--orca-foreground, inherit)',
          backgroundColor: 'var(--orca-background, transparent)',
          fontSize
        },
        '.cm-scroller': { fontFamily, lineHeight },
        '.cm-content': { caretColor: 'var(--orca-foreground, currentColor)' },
        '.cm-gutters': {
          color: 'var(--orca-muted-foreground, rgba(128,128,128,0.8))',
          backgroundColor: 'var(--orca-background, transparent)',
          borderRight: '1px solid var(--orca-border, rgba(128,128,128,0.25))'
        },
        '.cm-activeLine': { backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.035)' },
        '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--orca-foreground, inherit)' },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
          backgroundColor: isDark ? 'rgba(56,132,255,0.35)' : 'rgba(56,132,255,0.25)'
        }
      },
      { dark: isDark }
    ),
    syntaxHighlighting(isDark ? dark : light),
    typography?.wordWrap === 'on' ? EditorView.lineWrapping : []
  ]
}
