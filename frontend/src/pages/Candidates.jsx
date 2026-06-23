import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

function CandidateModal({ onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', source: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async () => {
    setError('');
    try {
      const c = await api.post('/candidates', form);
      onCreated(c);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>New candidate</h2>
        {error && <div className="error">{error}</div>}
        <div className="field"><label>Name</label><input value={form.name} onChange={set('name')} /></div>
        <div className="field"><label>Email</label><input type="email" value={form.email} onChange={set('email')} /></div>
        <div className="field"><label>Phone</label><input value={form.phone} onChange={set('phone')} /></div>
        <div className="field">
          <label>Source</label>
          <select value={form.source} onChange={set('source')}>
            <option value="">—</option>
            <option>LinkedIn</option>
            <option>Referral</option>
            <option>Careers Page</option>
            <option>Other</option>
          </select>
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={!form.name || !form.email}>Add candidate</button>
        </div>
      </div>
    </div>
  );
}

export default function Candidates() {
  const [candidates, setCandidates] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const { user } = useAuth();
  const canCreate = user.role === 'ADMIN' || user.role === 'RECRUITER';

  const load = (query = '') =>
    api.get(`/candidates${query ? `?q=${encodeURIComponent(query)}` : ''}`)
      .then(setCandidates)
      .catch((e) => setError(e.message));

  useEffect(() => { load(); }, []);

  useEffect(() => {
    const t = setTimeout(() => load(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Candidates</h1>
          <p className="subtle">Everyone in your talent pool</p>
        </div>
        {canCreate && <button className="btn btn-primary" onClick={() => setShowModal(true)}>New candidate</button>}
      </div>

      {error && <div className="error">{error}</div>}

      <div className="toolbar">
        <input placeholder="Search by name or email…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card">
        {!candidates ? (
          <div className="empty">Loading…</div>
        ) : candidates.length === 0 ? (
          <div className="empty">No candidates match. Add one to get started.</div>
        ) : (
          <table className="table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Source</th><th>Applications</th></tr>
            </thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.name}</td>
                  <td>{c.email}</td>
                  <td>{c.source ? <span className="chip">{c.source}</span> : '—'}</td>
                  <td>{c._count.applications}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showModal && (
        <CandidateModal onClose={() => setShowModal(false)} onCreated={() => { setShowModal(false); load(q); }} />
      )}
    </>
  );
}
