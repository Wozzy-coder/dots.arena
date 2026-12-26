interface ModelContext { registerTool(t: { name: string; description: string; inputSchema: unknown; annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean }; execute: (input: unknown) => Promise<unknown> }, o?: { signal?: AbortSignal }): Promise<void> | void }
export interface ToolInfo { name: string; area: string; description: string; read_only: boolean; input_schema: unknown }
/** WebMCP is experimental. Feature-detect it, and keep every control usable without it. */
export async function registerWebMcp(tools: ToolInfo[], run: (name: string, input: unknown) => Promise<unknown>, signal: AbortSignal): Promise<number> {
  const mc = (document as unknown as { modelContext?: ModelContext }).modelContext ?? (navigator as unknown as { modelContext?: ModelContext }).modelContext; if (typeof mc?.registerTool !== 'function') return 0; let n = 0;
  for (const t of tools) try { await mc.registerTool({ name: t.name, description: t.description, inputSchema: t.input_schema, annotations: { readOnlyHint: t.read_only, untrustedContentHint: true }, execute: async (input) => { try { return { content: [{ type: 'text', text: JSON.stringify(await run(t.name, input ?? {})) }] }; } catch (e) { return { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] }; } } }, { signal }); n++; } catch (e) { if (signal.aborted) break; console.warn('WebMCP registration failed', t.name, e); }
  return n;
}
