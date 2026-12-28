import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { isAndroidApp } from '../utils/platform.js';

export function useAndroidBack() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!isAndroidApp) return;
    let active = true;
    let subscription;
    import('@capacitor/app').then(async ({ App }) => {
      if (!active) return;
      subscription = await App.addListener('backButton', () => {
        const dialog = Array.from(document.querySelectorAll('dialog[open]')).at(-1);
        if (dialog) {
          // Respect each capture / proof / bid dialog's existing cancellation and busy guards.
          if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
        } else if (location.pathname === '/') {
          App.exitApp();
        } else if (window.history.state?.idx > 0) {
          navigate(-1);
        } else {
          navigate('/', { replace: true });
        }
      });
      if (!active) subscription.remove();
    });
    return () => { active = false; subscription?.remove(); };
  }, [navigate]);
}
