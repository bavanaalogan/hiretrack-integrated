import { useEffect, useState } from 'react';
import { api } from '../api.js';

const STAGE_LABELS = {
  APPLIED: 'Applied',
  SCREENING: 'Screening',
  INTERVIEW: 'Interview',
  OFFER: 'Offer',
  HIRED: 'Hired',
  REJECTED: 'Rejected',
};

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/dashboard/stats').then(setStats).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="error">{error}</div>;
  if (!stats) return <div className="empty">Loading…</div>;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="subtle">Hiring at a glance</p>
        </div>
      </div>

      <div className="stats">
        <div className="card stat">
          <div className="num">{stats.openJobs}</div>
          <div className="lbl">Open roles</div>
        </div>
        <div className="card stat">
          <div className="num">{stats.activeApplications}</div>
          <div className="lbl">In pipeline</div>
        </div>
        <div className="card stat">
          <div className="num">{stats.totalCandidates}</div>
          <div className="lbl">Candidates</div>
        </div>
        <div className="card stat accent">
          <div className="num">{stats.hired}</div>
          <div className="lbl">Hired</div>
        </div>
      </div>

      <div className="card" style={{ padding: '20px 22px' }}>
        <h3 style={{ marginBottom: 16, fontSize: 15 }}>Pipeline breakdown</h3>
        {Object.entries(stats.byStage).map(([stage, count]) => {
          const max = Math.max(1, ...Object.values(stats.byStage));
          return (
            <div key={stage} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
              <div style={{ width: 90, fontSize: 13, color: 'var(--muted)' }}>{STAGE_LABELS[stage]}</div>
              <div style={{ flex: 1, background: '#f0f1f4', borderRadius: 6, height: 22, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${(count / max) * 100}%`,
                    height: '100%',
                    background: stage === 'HIRED' ? 'var(--gold)' : 'var(--primary)',
                    minWidth: count ? 4 : 0,
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
              <div style={{ width: 28, textAlign: 'right', fontWeight: 600 }}>{count}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}
