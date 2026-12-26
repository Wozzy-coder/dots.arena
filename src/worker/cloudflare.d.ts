// The few Cloudflare types the Worker uses. The full type package replaces the DOM types the client needs.
interface SqlCursor { toArray(): Record<string, string | number | null>[] }
interface DurableState { storage: { sql: { exec(sql: string, ...p: (string | number | null)[]): SqlCursor }; transactionSync<T>(f: () => T): T }; blockConcurrencyWhile<T>(f: () => Promise<T>): Promise<T> }
interface ServerSocket extends WebSocket { accept(): void }
declare const WebSocketPair: new () => { 0: WebSocket; 1: ServerSocket };
declare module 'cloudflare:workers' { export class DurableObject<E = unknown> { constructor(ctx: DurableState, env: E); protected ctx: DurableState; protected env: E } }
declare module 'cloudflare:node' { export function handleAsNodeRequest(port: number, request: Request): Promise<Response> }
