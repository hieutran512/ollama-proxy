import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api/rest';
import { Layout } from './components/Layout';
import { RequireAuth } from './components/RequireAuth';
import { Login } from './pages/Login';
import { Setup } from './pages/Setup';
import { Overview } from './pages/Overview';
import { ProxyPage } from './pages/Proxy';
import { Models } from './pages/Models';
import { ApiKeys } from './pages/ApiKeys';
import { Users } from './pages/Users';
import { useAppStore } from './state/store';
import { useAdminSocketBindings } from './state/socketBindings';

export function App(): JSX.Element {
  const status = useAppStore((s) => s.authStatus);
  const setAuth = useAppStore((s) => s.setAuth);
  const setConfig = useAppStore((s) => s.setConfig);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let cancelled = false;
    void (async (): Promise<void> => {
      try {
        const r = await api.getMe();
        if (cancelled) return;
        if (r.kind === 'authenticated') {
          setAuth('authenticated', r.user);
          try {
            const cfg = await api.getConfig();
            if (!cancelled) setConfig(cfg);
          } catch {
            // best-effort
          }
        } else if (r.kind === 'needsSetup') {
          setAuth('needsSetup', null);
          if (location.pathname !== '/setup') navigate('/setup', { replace: true });
        } else {
          setAuth('unauthenticated', null);
        }
      } catch {
        if (!cancelled) setAuth('unauthenticated', null);
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, [setAuth, setConfig, navigate, location.pathname]);

  useAdminSocketBindings(status === 'authenticated');

  return (
    <Routes>
      <Route path="/setup" element={<Setup />} />
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/overview" element={<Overview />} />
        <Route path="/proxy" element={<ProxyPage />} />
        <Route path="/models" element={<Models />} />
        <Route path="/apikeys" element={<ApiKeys />} />
        <Route path="/users" element={<Users />} />
      </Route>
      <Route path="*" element={<Navigate to="/overview" replace />} />
    </Routes>
  );
}
