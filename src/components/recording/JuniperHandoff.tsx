import { useState } from 'react';
import { useTranslation } from '../../i18n';
import { Button } from '../ui';

export function JuniperHandoff({ text, className }: { text: string; className: string }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'idle' | 'opening' | 'ready' | 'error'>('idle');
  const api = window.electronAPI;

  if (!api?.openJuniperWithTranscript || !text.trim()) return null;

  const handleOpen = async () => {
    setStatus('opening');
    try {
      await api.openJuniperWithTranscript(text);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <Button type="button" size="sm" loading={status === 'opening'} onClick={handleOpen}>
        {t('recording.openJuniper')}
      </Button>
      <span className="text-xs text-surface-500 dark:text-surface-400" role="status">
        {status === 'ready' && t('recording.juniperPaste')}
        {status === 'error' && t('recording.juniperError')}
      </span>
    </div>
  );
}
