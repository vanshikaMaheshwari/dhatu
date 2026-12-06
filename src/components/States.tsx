import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react';
import { errorKey } from '../lib/errors';

export function Loading() {
  const { t } = useTranslation();
  return (
    <p role="status" className="muted">
      {t('common.loading')}
    </p>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="warning" role="alert">
      <IconAlertTriangle size={24} aria-hidden="true" />
      <div className="stack" style={{ gap: 8 }}>
        <span>{t(errorKey(error))}</span>
        {onRetry && (
          <button type="button" className="btn btn-secondary" onClick={onRetry}>
            <IconRefresh size={20} aria-hidden="true" />
            {t('common.retry')}
          </button>
        )}
      </div>
    </div>
  );
}

export function Warning({ children }: { children: ReactNode }) {
  return (
    <div className="warning" role="note">
      <IconAlertTriangle size={24} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
