// src/*.js 를 plugin/vendor 에 ESM 으로 묶는다. 두 파일이 같이 쓰는 CodeMirror 부분은
// chunk-*.js 로 한 번만 나가야 상태(EditorState 등)가 하나로 유지된다 — 그래서 splitting 을 켠다.
//
// 타입: src/*.js 의 export 문을 그대로 vendor/*.d.ts 로 복사한다. plugin/tsconfig.json 의 paths 가
// @codemirror/* 를 이 폴더의 node_modules 로 잇기 때문에, 플러그인 쪽 타입 검사가 진짜 타입을 본다.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const outdir = fileURLToPath(new URL('../plugin/vendor', import.meta.url))
const entries = ['core', 'languages']
rmSync(outdir, { recursive: true, force: true })
mkdirSync(outdir, { recursive: true })
for (const name of entries) {
  copyFileSync(fileURLToPath(new URL(`src/${name}.js`, import.meta.url)), `${outdir}/${name}.d.ts`)
}

await build({
  entryPoints: Object.fromEntries(entries.map((name) => [name, fileURLToPath(new URL(`src/${name}.js`, import.meta.url))])),
  outdir,
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
  logLevel: 'info'
})
