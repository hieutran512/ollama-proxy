import { Navigate } from 'react-router-dom';
import { useAppStore } from '../state/store';

export function RequireAuth({ children }: { children: JSX.Element }): JSX.Element {
  const status = useAppStore((s) => s.authStatus);
  if (status === 'needsSetup') return <Navigate to="/setup" replace />;
  if (status === 'unauthenticated') return <Navigate to="/login" replace />;
  if (status !== 'authenticated') {
    return (
      <div className="center-screen">
        <div className="muted">Loading…</div>
      </div>
    );
  }
  return children;
}
