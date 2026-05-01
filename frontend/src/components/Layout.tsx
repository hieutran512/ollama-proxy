import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../api/rest';
import { disconnectAdminSocket } from '../api/socket';
import { useAppStore } from '../state/store';

const navItems: Array<{ to: string; label: string }> = [
  { to: '/overview', label: 'Overview' },
  { to: '/proxy', label: 'Proxy' },
  { to: '/models', label: 'Models' },
  { to: '/apikeys', label: 'API Keys' },
  { to: '/users', label: 'Users' },
];

export function Layout(): JSX.Element {
  const user = useAppStore((s) => s.user);
  const setAuth = useAppStore((s) => s.setAuth);
  const socketConnected = useAppStore((s) => s.socketConnected);
  const navigate = useNavigate();

  async function logout(): Promise<void> {
    try {
      await api.logout();
    } catch {
      // best-effort
    }
    disconnectAdminSocket();
    setAuth('unauthenticated', null);
    navigate('/login');
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <h1>Ollama Proxy</h1>
        <nav>
          {navItems.map((it) => (
            <NavLink key={it.to} to={it.to}>
              {it.label}
            </NavLink>
          ))}
        </nav>
        <div style={{ marginTop: 24, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
            signed in as{' '}
            <strong className="mono" style={{ color: 'var(--text)' }}>
              {user?.username ?? '—'}
            </strong>
          </div>
          <div style={{ marginBottom: 12 }}>
            <span
              className={`tag ${socketConnected ? 'ok' : 'danger'}`}
              title={socketConnected ? 'Live socket connection to backend' : 'No socket connection'}
              data-testid="socket-status"
            >
              <span
                style={{
                  display: 'inline-block',
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  marginRight: 6,
                  background: socketConnected ? 'var(--ok)' : 'var(--danger)',
                  verticalAlign: 'middle',
                }}
              />
              {socketConnected ? 'live' : 'offline'}
            </span>
          </div>
          <button onClick={() => void logout()} style={{ width: '100%' }}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
