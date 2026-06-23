import { useEffect, useState } from 'react';
import { api, getToken } from '../api.js';

function ScoreBar({ label, value }) {
  return (
    <div className="score-row">
      <span className="score-label">{label}</span>
      <div className="score-track"><div className="score-fill" style={{ width: `${value}%` }} /></div>
      <span className="score-val">{value}</span>
    </div>
  );
}

function EmailDraft({ draft }) {
  const [copied, setCopied] = useState(false);
  if (!draft) return null;
  const copy = () => {
    navigator.clipboard?.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="draft">
      <div className="draft-head">
        <strong>Email draft for candidate</strong>
        <button className="link-btn" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <div className="mono" style={{ marginBottom: 6 }}>Subject: {draft.subject}</div>
      <pre className="draft-body">{draft.body}</pre>
    </div>
  );
}

function ScheduleInterview({ appId, job, currentRound, onScheduled }) {
  const [users, setUsers] = useState([]);
  const [interviewerId, setInterviewerId] = useState('');
  const [when, setWhen] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { api.get('/users').then(setUsers).catch(() => {}); }, []);

  const maxRounds = job?.maxInterviewRounds || 1;
  const nextRound = (currentRound || 0) + 1;
  const capReached = nextRound > maxRounds;

  const schedule = async () => {
    setError('');
    try {
      const res = await api.post(`/applications/${appId}/interviews`, {
        interviewerId,
        scheduledAt: new Date(when).toISOString(),
      });
      onScheduled(res.emailDraft);
      setInterviewerId('');
      setWhen('');
    } catch (e) {
      setError(e.message);
    }
  };

  if (capReached) {
    return (
      <div className="inset">
        <strong>Schedule an interview</strong>
        <p className="subtle" style={{ marginTop: 8 }}>
          This candidate has completed all {maxRounds} allowed interview round(s). No further rounds can be scheduled — move them to an offer or a decision.
        </p>
      </div>
    );
  }

  return (
    <div className="inset">
      <strong>Schedule round {nextRound} of {maxRounds}</strong>
      {error && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
      <div className="field" style={{ marginTop: 10 }}>
        <label>Interviewer</label>
        <select value={interviewerId} onChange={(e) => setInterviewerId(e.target.value)}>
          <option value="">Select…</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
        </select>
      </div>
      <div className="field">
        <label>Date & time</label>
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </div>
      <button className="btn btn-primary" disabled={!interviewerId || !when} onClick={schedule}>Assign interview</button>
    </div>
  );
}

function ScorecardForm({ interviewId, onSubmitted }) {
  const [score, setScore] = useState(70);
  const [rec, setRec] = useState('YES');
  const [comments, setComments] = useState('');
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    try {
      const res = await api.post(`/interviews/${interviewId}/scorecard`, {
        overallScore: Number(score),
        recommendation: rec,
        comments,
      });
      onSubmitted(res);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="inset">
      <strong>Submit feedback</strong>
      {error && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
      <div className="field" style={{ marginTop: 10 }}>
        <label>Overall score (0–100): {score}</label>
        <input type="range" min="0" max="100" value={score} onChange={(e) => setScore(e.target.value)} />
      </div>
      <div className="field">
        <label>Recommendation</label>
        <select value={rec} onChange={(e) => setRec(e.target.value)}>
          <option value="STRONG_YES">Strong yes</option>
          <option value="YES">Yes</option>
          <option value="NO">No</option>
          <option value="STRONG_NO">Strong no</option>
        </select>
      </div>
      <div className="field">
        <label>Comments</label>
        <textarea rows={3} value={comments} onChange={(e) => setComments(e.target.value)} />
      </div>
      <button className="btn btn-primary" onClick={submit}>Save feedback</button>
    </div>
  );
}

function DecisionBanner({ decision }) {
  if (!decision) return null;
  const map = {
    ADVANCE_NEXT_ROUND: { cls: 'good', text: `Cleared round ${decision.round}/${decision.maxRounds} (avg ${decision.average}). Schedule the next round.` },
    OFFER: { cls: 'good', text: `Cleared the final round (avg ${decision.average}). Offer letter auto-generated below.` },
    REJECTED: { cls: 'low', text: `Scored ${decision.average} (below ${decision.threshold}). Auto-rejected per job settings.` },
    FLAGGED_FOR_REVIEW: { cls: 'low', text: `Scored ${decision.average}/${decision.threshold} in round ${decision.round}. Flagged for a human decision.` },
  };
  const d = map[decision.outcome] || { cls: '', text: `Round ${decision.round} average ${decision.average}.` };
  return <div className={`decision ${d.cls}`}>{d.text}</div>;
}

function ParsedResume({ parsed, parserSource }) {
  if (!parsed) return null;
  return (
    <div className="drawer-section">
      <div className="section-title">
        Parsed resume
        {parserSource && (
          <span className="badge" style={{ marginLeft: 8 }}>
            {parserSource === 'llm' ? 'AI parser' : parserSource === 'heuristic-fallback' ? 'fallback parser' : parserSource}
          </span>
        )}
      </div>
      <div style={{ fontSize: 13, marginTop: 8 }}>
        {typeof parsed.total_experience_years === 'number' && (
          <div className="subtle">
            Experience: {parsed.total_experience_years} yrs total
            {typeof parsed.technical_experience_years === 'number' && ` · ${parsed.technical_experience_years} yrs technical`}
          </div>
        )}
        {Array.isArray(parsed.skills) && parsed.skills.length > 0 && (
          <div className="chips" style={{ marginTop: 8 }}>
            {parsed.skills.slice(0, 24).map((s, i) => <span key={i} className="chip">{s}</span>)}
          </div>
        )}
      </div>
    </div>
  );
}

function OfferPanel({ app, onChanged }) {
  const [offer, setOffer] = useState(app.offer || null);
  const [salary, setSalary] = useState(app.offer?.salary || '');
  const [startDate, setStartDate] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const generate = async () => {
    setBusy(true); setError('');
    try {
      const res = await api.post(`/offers/application/${app.id}/generate`, {
        salary: salary || undefined,
        startDate: startDate ? new Date(startDate).toISOString() : undefined,
      });
      setOffer(res);
      onChanged?.();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const setStatus = async (status) => {
    setError('');
    try {
      const res = await api.patch(`/offers/${offer.id}/status`, { status });
      setOffer(res);
      onChanged?.();
    } catch (e) { setError(e.message); }
  };

  const copy = () => {
    navigator.clipboard?.writeText(`Subject: ${offer.subject}\n\n${offer.body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const download = () => {
    fetch(`/api/offers/${offer.id}/download`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then((r) => r.blob())
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `offer_${app.candidate.name.replace(/[^a-z0-9]/gi, '_')}.txt`;
        a.click();
        URL.revokeObjectURL(url);
      })
      .catch(() => setError('Could not download the letter.'));
  };

  return (
    <div className="drawer-section">
      <div className="section-title">
        Offer
        {offer && <span className={`badge ${offer.status === 'ACCEPTED' ? 'open' : 'on_hold'}`} style={{ marginLeft: 8 }}>{offer.status.toLowerCase()}</span>}
      </div>
      {error && <div className="error" style={{ marginTop: 8 }}>{error}</div>}

      <div className="inset" style={{ marginTop: 8 }}>
        <div className="field">
          <label>Salary (optional)</label>
          <input value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="e.g. $120,000 / year" />
        </div>
        <div className="field">
          <label>Start date (optional)</label>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <button className="btn btn-primary" onClick={generate} disabled={busy}>
          {busy ? 'Generating…' : offer ? 'Regenerate letter' : 'Generate offer letter'}
        </button>
      </div>

      {offer && (
        <div className="draft" style={{ marginTop: 10 }}>
          <div className="draft-head">
            <strong>Offer letter</strong>
            <span>
              <button className="link-btn" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
              {' · '}
              <button className="link-btn" onClick={download}>Download</button>
            </span>
          </div>
          <div className="mono" style={{ marginBottom: 6 }}>Subject: {offer.subject}</div>
          <pre className="draft-body">{offer.body}</pre>
          <div className="row-actions" style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={() => setStatus('SENT')}>Mark sent</button>
            <button className="btn btn-primary" onClick={() => setStatus('ACCEPTED')}>Mark accepted → Hire</button>
            <button className="btn btn-ghost" onClick={() => setStatus('DECLINED')}>Mark declined</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ApplicationDrawer({ applicationId, onClose, onChanged }) {
  const [app, setApp] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(null);
  const [decision, setDecision] = useState(null);

  const load = () => api.get(`/applications/${applicationId}`).then(setApp).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [applicationId]);

  const b = app?.matchBreakdown;
  const showOffer = app && (app.stage === 'OFFER' || app.stage === 'HIRED' || app.offer);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        {error && <div className="error">{error}</div>}
        {!app ? (
          <div className="empty">Loading…</div>
        ) : (
          <>
            <div className="drawer-head">
              <div>
                <h2>{app.candidate.name}</h2>
                <div className="subtle">{app.candidate.email} · {app.job.title}</div>
              </div>
              <button className="btn btn-ghost" onClick={onClose}>Close</button>
            </div>

            <div className="drawer-section">
              <div className="section-title">
                Match score
                {app.matchScore != null && (
                  <span className={`score-pill ${app.matchScore >= 70 ? 'good' : app.matchScore >= 50 ? 'mid' : 'low'}`}>
                    {app.matchScore}/100
                  </span>
                )}
                {app.flaggedForReview && <span className="badge on_hold" style={{ marginLeft: 8 }}>Flagged for review</span>}
              </div>
              {b ? (
                <div style={{ marginTop: 10 }}>
                  <ScoreBar label="Skill coverage" value={b.skillCoverage} />
                  <ScoreBar label="JD similarity" value={b.similarity} />
                  <ScoreBar label="Experience" value={b.experienceMatch} />
                  <div style={{ marginTop: 10, fontSize: 13 }}>
                    <div><span className="subtle">Matched:</span> {b.matchedSkills?.join(', ') || '—'}</div>
                    <div><span className="subtle">Missing:</span> {b.missingSkills?.join(', ') || '—'}</div>
                    <div className="subtle" style={{ marginTop: 4 }}>
                      Detected experience: {b.yearsDetected} yrs
                      {b.source === 'parser' && ' (from parsed resume)'}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="subtle" style={{ marginTop: 8 }}>No resume scored for this application.</p>
              )}
            </div>

            <ParsedResume parsed={app.candidate.parsedData} parserSource={app.candidate.parserSource} />

            <div className="drawer-section">
              <div className="section-title">Interviews</div>
              {app.interviews.length === 0 && <p className="subtle">No interviews scheduled.</p>}
              {app.interviews.map((iv) => (
                <div key={iv.id} className="iv-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>Round {iv.round} · {iv.interviewer.name}</strong>
                    <span className="badge">{iv.status.toLowerCase()}</span>
                  </div>
                  <div className="subtle">{new Date(iv.scheduledAt).toLocaleString()}</div>
                  {iv.scorecard ? (
                    <div style={{ marginTop: 8, fontSize: 13 }}>
                      <span className="score-pill good">{iv.scorecard.overallScore}/100</span>{' '}
                      {iv.scorecard.recommendation.replace('_', ' ').toLowerCase()}
                      {iv.scorecard.comments && <div className="subtle" style={{ marginTop: 4 }}>{iv.scorecard.comments}</div>}
                    </div>
                  ) : (
                    <ScorecardForm
                      interviewId={iv.id}
                      onSubmitted={(res) => { setDecision(res.decision); load(); onChanged?.(); }}
                    />
                  )}
                </div>
              ))}
              <DecisionBanner decision={decision} />
              <ScheduleInterview
                appId={app.id}
                job={app.job}
                currentRound={app.currentRound}
                onScheduled={(d) => { setDraft(d); load(); onChanged?.(); }}
              />
            </div>

            <EmailDraft draft={draft} />

            {showOffer && <OfferPanel app={app} onChanged={() => { load(); onChanged?.(); }} />}

            <div className="drawer-section">
              <div className="section-title">Activity</div>
              {app.activityLogs.map((log) => (
                <div key={log.id} className="activity-row">
                  <span>{log.action.replace(/_/g, ' ').toLowerCase()}{log.toStage ? ` → ${log.toStage.toLowerCase()}` : ''}</span>
                  <span className="mono">{new Date(log.createdAt).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
