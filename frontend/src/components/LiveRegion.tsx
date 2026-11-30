import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

const AnnounceContext = createContext<(message: string) => void>(() => undefined);

/** One polite live region for status messages (WCAG 4.1.3); errors in forms use role="alert" next to the form. */
export function LiveRegionProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  const announce = useCallback((m: string) => {
    setMessage('');
    // Re-set on the next frame so repeating the same message is announced again.
    requestAnimationFrame(() => setMessage(m));
  }, []);
  return (
    <AnnounceContext.Provider value={announce}>
      {children}
      <div className="status-toast" role="status" aria-live="polite" aria-atomic="true" data-testid="live-region">
        {message}
      </div>
    </AnnounceContext.Provider>
  );
}

export const useAnnounce = () => useContext(AnnounceContext);
