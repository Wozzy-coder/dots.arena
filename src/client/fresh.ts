/**
 * After a new version is published, the parts of the old one are gone. A page that is still open then starts over with the new version.
 * Nothing happens while the published page still names the script that runs here, or while somebody is writing.
 */
export async function renew() {
  const own = document.querySelector<HTMLScriptElement>('script[type=module][src]'), field = document.activeElement; if (!own || ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value)) return;
  try { const r = await fetch('/', { cache: 'no-store' }); if (r.ok && !(await r.text()).includes(new URL(own.src).pathname)) location.reload(); } catch { /* no connection: the page stays as it is */ }
}
addEventListener('vite:preloadError', () => void renew());
