import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/rest';
import type { User } from '../types/domain';
import { useAppStore } from '../state/store';

export function Users(): JSX.Element {
  const me = useAppStore((s) => s.user);
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPassword, setEditPassword] = useState('');

  async function refresh(): Promise<void> {
    try {
      setUsers(await api.getUsers());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to load');
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function create(): Promise<void> {
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    try {
      await api.createUser(newUsername.trim(), newPassword);
      setNewUsername('');
      setNewPassword('');
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'create failed');
    }
  }

  async function changePassword(id: string): Promise<void> {
    if (editPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    try {
      await api.setUserPassword(id, editPassword);
      setEditingId(null);
      setEditPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'update failed');
    }
  }

  async function remove(id: string): Promise<void> {
    if (!confirm('Remove this admin?')) return;
    try {
      await api.deleteUser(id);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'delete failed');
    }
  }

  return (
    <>
      <div className="panel">
        <h2>Add administrator</h2>
        <div className="grid grid-3">
          <div className="field">
            <label>Username</label>
            <input value={newUsername} onChange={(e) => setNewUsername(e.target.value)} />
          </div>
          <div className="field">
            <label>Password (min 8)</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
            />
          </div>
          <div className="field">
            <label>&nbsp;</label>
            <button onClick={() => void create()} disabled={newUsername.length === 0 || newPassword.length < 8}>
              Add
            </button>
          </div>
        </div>
        {error !== null && <div className="error">{error}</div>}
      </div>

      <div className="panel">
        <h2>Existing administrators</h2>
        {users.length === 0 ? (
          <div className="muted">None.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.username}</strong>
                    {u.id === me?.id && <span className="tag ok" style={{ marginLeft: 8 }}>you</span>}
                  </td>
                  <td className="muted mono">{new Date(u.createdAt).toLocaleString()}</td>
                  <td className="row">
                    {editingId === u.id ? (
                      <>
                        <input
                          type="password"
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          placeholder="new password"
                          style={{ maxWidth: 200 }}
                        />
                        <button onClick={() => void changePassword(u.id)}>Save</button>
                        <button
                          onClick={() => {
                            setEditingId(null);
                            setEditPassword('');
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            setEditingId(u.id);
                            setEditPassword('');
                          }}
                        >
                          Change password
                        </button>
                        <button
                          className="danger"
                          onClick={() => void remove(u.id)}
                          disabled={u.id === me?.id}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
