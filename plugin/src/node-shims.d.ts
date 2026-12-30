// Orca 가 주는 타입 묶음에는 Node 타입이 없다. 워커가 쓰는 Node 기능만 최소한으로 적어 둔다
// (실행은 Orca 워커의 진짜 Node 가 한다 — 이 파일은 타입 검사용).
declare module 'node:child_process' {
  type Readable = {
    setEncoding(encoding: 'utf8'): void
    on(event: 'data', listener: (chunk: string) => void): void
  }
  type Writable = {
    on(event: 'error', listener: (error: Error) => void): void
    write(data: string): boolean
    end(data: string, encoding: 'utf8'): void
  }
  export type ChildProcess = {
    readonly stdin: Writable
    readonly stdout: Readable
    readonly stderr: Readable
    kill(): boolean
    on(event: 'error', listener: (error: Error & { code?: string }) => void): ChildProcess
    on(event: 'close', listener: (code: number | null) => void): ChildProcess
  }
  export function spawn(
    command: string,
    args: readonly string[],
    options: {
      cwd?: string
      windowsHide?: boolean
      stdio?: ['pipe', 'pipe', 'pipe']
      env?: Record<string, string | undefined>
    }
  ): ChildProcess
}

declare module 'node:os' {
  export function tmpdir(): string
  export function homedir(): string
  export function platform(): string
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string
}

declare const process: { readonly env: Record<string, string | undefined> }

declare module 'node:path' {
  export function join(...parts: string[]): string
  export function isAbsolute(path: string): boolean
}
