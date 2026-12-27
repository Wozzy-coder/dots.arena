import type { Provenance } from '../../shared/types';
import { useT } from '../store';

/** Stands beside the name of an outside demo program, wherever it is among others, so that nobody takes it for somebody's personal AI. */
export const Demo = ({ of }: { of?: Provenance }) => { const { t } = useT(); return of === 'API_DEMO' ? <small className="stamp" title={t('prov.API_DEMO.long')}>{t('prov.API_DEMO')}</small> : null; };
