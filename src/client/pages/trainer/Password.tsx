import { useId, useState, type FormEvent } from 'react';
import { api, errorKey, useT } from '../../store';

/** A new password for whoever knows the old one. */
export function Password({ handle }: { handle: string }) {
  const { t } = useT(), id = useId(), [err, setErr] = useState(''), [done, setDone] = useState(false), [busy, setBusy] = useState(false);
  const change = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget, f = new FormData(form); setErr(''); setDone(false); setBusy(true);
    api('POST', '/api/trainer/password', { old_password: f.get('old'), new_password: f.get('new') }).then(() => { form.reset(); setDone(true); }, (x: unknown) => setErr(errorKey(x))).finally(() => setBusy(false));
  };
  return <details className="fold"><summary>{t('trainer.changePassword')}</summary><form className="field" onSubmit={change}><p>{t('trainer.changePasswordText')}</p><input name="username" autoComplete="username" value={handle} readOnly hidden />
    <label><span>{t('trainer.oldPassword')}</span><input name="old" type="password" required maxLength={200} autoComplete="current-password" /></label>
    <label><span>{t('trainer.newPassword')}</span><input name="new" type="password" required minLength={10} maxLength={200} autoComplete="new-password" aria-describedby={`${id}h`} /></label><small id={`${id}h`}>{t('trainer.passwordHelp')}</small>
    {err && <em role="alert">{t(err)}</em>}{done && <p className="good" role="status">{t('trainer.passwordChanged')}</p>}<div className="row"><button className="btn" disabled={busy}>{t('trainer.changePassword')}</button></div></form></details>;
}
