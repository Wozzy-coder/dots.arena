type Run = (name: string, input: unknown) => Promise<unknown>;
interface ModelContext { registerTool(t: { name: string; description: string; inputSchema: unknown; annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean }; execute: (input: unknown) => Promise<unknown> }, o?: { signal?: AbortSignal }): Promise<void> | void }
interface ToolManager { registerTool(t: { name: string; naturalLanguageProperties: { description: string; inputSchema: unknown; outputSchema: unknown; annotations?: { effectHint?: 'none' | 'modifies' | 'consequential'; outputTrustHint?: 'trusted' | 'untrusted'; audienceHint?: 'user' | 'developer' } }; execute: (input: unknown) => Promise<unknown> }, o?: { signal?: AbortSignal }): Promise<void> | void; waitForToolsUntil?(p: Promise<unknown>): void }
export interface ToolInfo { name: string; area: string; /** the permission it needs */ scope: string; description: string; read_only: boolean; input_schema: unknown }

let settled: () => void = () => undefined;
/** Tells the browser that tools are coming: they are registered once the agent is connected. */
export function expectTools() { try { (window as unknown as { toolManager?: ToolManager }).toolManager?.waitForToolsUntil?.(new Promise<void>((r) => { settled = r; })); } catch { /* only a hint */ } }
/**
 * WebMCP is experimental and has changed its form: `window.toolManager` in the current draft, `modelContext` on the document or navigator in earlier ones.
 * Take whichever the browser offers, and keep every control usable without it.
 */
export async function registerWebMcp(tools: ToolInfo[], run: Run, signal: AbortSignal): Promise<number> {
  const tm = (window as unknown as { toolManager?: ToolManager }).toolManager, mc = (document as unknown as { modelContext?: ModelContext }).modelContext ?? (navigator as unknown as { modelContext?: ModelContext }).modelContext;
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e)), each = async (add: (t: ToolInfo) => Promise<void> | void) => { let n = 0; for (const t of tools) try { await add(t); n++; } catch (e) { if (signal.aborted) break; console.warn('WebMCP registration failed', t.name, e); } return n; };
  let n = 0;
  if (typeof tm?.registerTool === 'function') n = await each((t) => tm.registerTool({ name: t.name, naturalLanguageProperties: { description: t.description, inputSchema: t.input_schema, outputSchema: { type: 'object' }, annotations: { effectHint: t.read_only ? 'none' : 'modifies', outputTrustHint: 'untrusted', audienceHint: 'user' } }, execute: (input) => run(t.name, input ?? {}) }, { signal }));
  if (!n && !signal.aborted && typeof mc?.registerTool === 'function') n = await each((t) => mc.registerTool({ name: t.name, description: t.description, inputSchema: t.input_schema, annotations: { readOnlyHint: t.read_only, untrustedContentHint: true }, execute: async (input) => { try { return { content: [{ type: 'text', text: JSON.stringify(await run(t.name, input ?? {})) }] }; } catch (e) { return { isError: true, content: [{ type: 'text', text: why(e) }] }; } } }, { signal }));
  settled(); return n;
}
