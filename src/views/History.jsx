// What you listened to, newest first.
import { useEffect, useMemo, useState } from 'react';
import * as Icon from '../components/Icons.jsx';
import { TrackList, Loading, useAsync } from '../components/common.jsx';
import * as api from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { played, joinHistory } from '../lib/history.js';

/** The list, for this page and for the queue's second tab: { days: [{ title, tracks }], loading, here }. here: it's only what this device remembers. */
export function useHistory() {
  const items = useStore(played, (s) => s.items);
  const { data, loading, error, retry } = useAsync(() => api.getHistory(), []);
  useEffect(() => {
    window.addEventListener('tm:reload', retry);
    return () => window.removeEventListener('tm:reload', retry);
  }, []);
  const days = useMemo(() => joinHistory(data?.shelves || null, items), [data, items]);
  return { days, loading: loading && !data && !items.length, here: !loading && (!!error || !data?.shelves?.length) };
}

export function HistoryView() {
  const { days, loading, here } = useHistory();
  const [q, setQ] = useState('');
  const want = q.trim().toLowerCase();
  const shown = want ? days.map((d) => ({ ...d, tracks: d.tracks.filter((t) => `${t.title} ${(t.artists || []).map((a) => a.name).join(' ')} ${t.album?.name || ''}`.toLowerCase().includes(want)) })).filter((d) => d.tracks.length) : days;
  return (
    <div className="view">
      <div className="view-inner">
        <div className="hist-head">
          <div>
            <h1 className="page-title">Listening history</h1>
            <p className="muted">{here ? 'What you played on this device.' : 'What you played with your account, on all your devices.'}</p>
          </div>
          {days.length > 0 && (
            <div className="lib-find inline">
              <Icon.Search size={14} />
              <input value={q} placeholder="Search your history" onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
        </div>
        {loading && <Loading />}
        {shown.map((d, i) => (
          <section className="hist-day fade-in" key={d.title + i}>
            <h2>{d.title}</h2>
            <TrackList tracks={d.tracks} context={{ type: 'history', id: 'history:' + d.title, title: 'Listening history', route: { name: 'history' } }} numbered={false} compact />
          </section>
        ))}
        {!loading && !shown.length && <div className="empty">{want ? 'No matches' : 'Songs show up here once you’ve listened to them for a bit.'}</div>}
      </div>
    </div>
  );
}
