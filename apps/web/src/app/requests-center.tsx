'use client';
import { relativeAge } from "./translate";
import { useI18n } from "./i18n";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type RequestItem = {
  id: string;
  title: string;
  message: string;
  status: 'CREATED' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  category: string;
  createdAt: string;
  guest?: { firstName?: string; lastName?: string; name?: string };
  room?: { number?: string | number; name?: string } | null;
};

const statuses = ['OPEN', 'ALL', 'CREATED', 'ACKNOWLEDGED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
const nextStatus: Partial<Record<RequestItem['status'], RequestItem['status']>> = {
  CREATED: 'ACKNOWLEDGED',
  ACKNOWLEDGED: 'IN_PROGRESS',
  IN_PROGRESS: 'COMPLETED',
};
const actionLabels: Partial<Record<RequestItem['status'], string>> = { CREATED: 'Accept', ACKNOWLEDGED: 'Start work', IN_PROGRESS: 'Complete' };
const isOpen = (status: RequestItem['status']) => status !== 'COMPLETED' && status !== 'CANCELLED';

export function RequestsCenter({ focusedRequestId, onFocusConsumed }: { focusedRequestId?: string | null; onFocusConsumed?: () => void }) {
  const { t, locale } = useI18n();
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [filter, setFilter] = useState<(typeof statuses)[number]>('OPEN');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const [updating, setUpdating] = useState<string | null>(null);

  const load = useCallback(async () => {
    const base = process.env.NEXT_PUBLIC_API_URL ?? '/api';
    const request = ++generation.current;
    setLoading(true);
    try {
      const response = await fetch(`${base}/requests`, { credentials: 'include' });
      if (!response.ok) throw new Error(`Unable to load requests (${response.status}).`);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('Invalid request queue response.');
      if (request === generation.current) { setRequests(data); setLoadError(null); }
    } catch (err) {
      if (request === generation.current) setLoadError(err instanceof Error ? err.message : 'Unable to load requests.');
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (focusedRequestId) setFilter('ALL');
    void load();
    return () => { generation.current++; };
  }, [focusedRequestId, load]);
  useEffect(() => {
    if (!focusedRequestId || loading || loadError) return;
    const target = document.getElementById(`request-${focusedRequestId}`);
    if (target) { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); target.focus(); }
    onFocusConsumed?.();
  }, [focusedRequestId, loading, loadError, requests, onFocusConsumed]);

  const updateStatus = async (request: RequestItem) => {
    if (busy.current) return;
    setMutationError(null);
    const status = nextStatus[request.status];
    if (!status) return;
    const base = process.env.NEXT_PUBLIC_API_URL ?? '/api';
    busy.current = true;
    setUpdating(request.id);
    try {
      const response = await fetch(`${base}/requests/${request.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(typeof errorBody?.message === 'string' ? errorBody.message : `Status update failed (${response.status}).`);
      }
      await load();
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      busy.current = false;
      setUpdating(null);
    }
  };

  const visible = useMemo(() => filter === 'ALL' ? requests : filter === 'OPEN' ? requests.filter((item) => isOpen(item.status)) : requests.filter((item) => item.status === filter), [filter, requests]);
  const open = requests.filter((item) => isOpen(item.status)).length;
  const urgent = requests.filter((item) => item.priority === 'URGENT' && isOpen(item.status)).length;

  return (
    <section className="requests-center">
      <div className="requests-hero">
        <div>
          <span className="panel-kicker">{t("OPERATIONS / GUEST COMMUNICATION")}</span>
          <h2>{t("Requests center")}</h2>
          <p>{t("Every guest request, from arrival to completion, in one operational queue.")}</p>
        </div>
        <button className="refresh-button" onClick={() => void load()} disabled={loading || !!updating}>{t("↻")}{t(loading ? t('Syncing') : t('Sync'))}</button>
      </div>

      <div className="request-stats">
        <Stat label={t("Open")} value={String(open)} />
        <Stat label={t("Urgent")} value={String(urgent)} tone={urgent ? 'danger' : ''} />
        <Stat label={t("Total")} value={String(requests.length)} />

      </div>

      <p className="operational-guidance" role="note">{t('Request completion does not complete housekeeping work. Finish the assigned task separately.')}</p>
      <div className="request-toolbar">
        <div className="request-filters">
          {statuses.map((status) => (
            <button key={status} className={filter === status ? 'selected' : ''} onClick={() => setFilter(status)} aria-pressed={filter === status}>{t(status.replaceAll('_', ' '))}</button>
          ))}
        </div>
        <span className="queue-count">{visible.length} {visible.length === 1 ? t('request') : t('requests')}</span>
      </div>

      {mutationError && <div className="request-error" role="alert">{t(mutationError)} <button className="refresh-button" onClick={() => void load()}>{t("Refresh queue")}</button></div>}
      {loading ? (
        <div className="request-empty"><span className="loading-orb" /><strong>{t("Loading operational queue")}</strong><span>{t("Connecting to Vantara source of truth...")}</span></div>
      ) : loadError ? (
        <div className="request-empty" role="alert"><strong>{t(loadError)}</strong><button className="refresh-button" onClick={() => void load()}>{t("Retry")}</button></div>
      ) : visible.length === 0 ? (
        <div className="request-empty"><span className="empty-mark">{t("✓")}</span><strong>{t("No requests in this view")}</strong><span>{t("The queue is clear for this status filter.")}</span></div>
      ) : (
        <div className="request-list">
          {visible.map((request) => <RequestCard key={request.id} request={request} highlighted={focusedRequestId === request.id} updating={!!updating} isUpdatingThis={updating === request.id} onAdvance={updateStatus} />)}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  const { t, locale } = useI18n();
  return <div className={`request-stat ${tone}`}><span>{t(label)}</span><strong>{value}</strong></div>;
}

function RequestCard({ request, updating, isUpdatingThis, highlighted, onAdvance }: { request: RequestItem; updating: boolean; isUpdatingThis: boolean; highlighted: boolean; onAdvance: (request: RequestItem) => void }) {
  const { t, locale } = useI18n();
  const guestName = request.guest?.name ?? ([request.guest?.firstName, request.guest?.lastName].filter(Boolean).join(' ') || 'Guest');
  const room = request.room?.number ?? request.room?.name ?? 'Unassigned';
  const next = nextStatus[request.status];
  const age = relativeAge(request.createdAt, locale);
  return (
    <article id={`request-${request.id}`} tabIndex={-1} className={`request-card priority-${request.priority.toLowerCase()} ${highlighted ? 'request-highlighted' : ''}`}>
      <div className="request-card-main">
        <div className="request-card-top">
          <span className={`request-priority ${request.priority.toLowerCase()}`}>{t(request.priority)}</span>
          <span className="request-age">{age}</span>
        </div>
        <h3>{request.title}</h3>
        <p>{request.message}</p>
        <div className="request-meta"><span>{t("ROOM")}<b>{room}</b></span><span>{t("GUEST")}<b>{guestName}</b></span><span>{t("CATEGORY")}<b>{t(request.category.replace('_', ' '))}</b></span></div>
      </div>
      <div className="request-card-side">
        <span className={`request-status ${request.status.toLowerCase()}`}><i /> {t(request.status.replace('_', ' '))}</span>
        {next ? <button className="advance-button" onClick={() => onAdvance(request)} disabled={updating}>{t(isUpdatingThis ? t('Updating...') : actionLabels[request.status] ?? '')}</button> : <span className="completed-label">{t("✓")}{t(request.status === 'COMPLETED' ? t('Completed') : t('Cancelled'))}</span>}
      </div>
    </article>
  );
}
