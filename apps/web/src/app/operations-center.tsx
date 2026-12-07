'use client';
import { useI18n } from "./i18n";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './operations-center.css';

type Mode = 'housekeeping' | 'maintenance';
type OpsItem = {
  id: string;
  title: string;
  description?: string;
  notes?: string;
  status: string;
  priority: string;
  blocksRoom: boolean;
  assignedTo?: string | null;
  assignedStaffId?: string | null;
  propertyId: string;
  assignedStaff?: { membership: { user: { name: string } } } | null;
  createdAt: string;
  room: { number: string; roomType?: { name?: string } };
  property: { name: string };
};

type Assignee = { id: string; propertyId: string | null; membership: { user: { name: string } } };

const flows: Record<Mode, Record<string, string | undefined>> = {
  housekeeping: { PENDING: 'ASSIGNED', ASSIGNED: 'IN_PROGRESS', IN_PROGRESS: 'COMPLETED' },
  maintenance: { OPEN: 'ASSIGNED', ASSIGNED: 'IN_PROGRESS', IN_PROGRESS: 'RESOLVED' },
};

const terminal: Record<Mode, string[]> = {
  housekeeping: ['COMPLETED', 'CANCELLED'],
  maintenance: ['RESOLVED', 'CANCELLED'],
};

export function OperationsCenter({ base, mode, canManage }: { base: string; mode: Mode; canManage: boolean }) {
  const { t, locale } = useI18n();
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const busy = useRef(false);
  const generation = useRef(0);
  const [items, setItems] = useState<OpsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [filter, setFilter] = useState('OPEN');

  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    try {
      const readList = async (path: string) => {
        const response = await fetch(`${base}/${path}`, { credentials: 'include', cache: 'no-store' });
        if (!response.ok) throw new Error(`Unable to load ${mode} (${response.status}).`);
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error('Invalid operations response.');
        return data;
      };
      const [work, candidates] = await Promise.allSettled([
        readList(mode), canManage ? readList(`${mode}/assignees`) : Promise.resolve([]),
      ]);
      if (request !== generation.current) return;
      setAssignmentError(candidates.status === 'rejected');
      setAssignees(candidates.status === 'fulfilled' ? candidates.value : []);
      if (work.status === 'rejected') throw work.reason;
      setItems(work.value);
      setLoadError(null);
    } catch (err) {
      if (request === generation.current) setLoadError(err instanceof Error ? err.message : `Unable to load ${mode}.`);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [base, mode, canManage]);

  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);

  const visible = useMemo(() => filter === 'ALL' ? items : filter === 'OPEN' ? items.filter((item) => !terminal[mode].includes(item.status)) : items.filter((item) => item.status === filter), [filter, items, mode]);
  const urgent = items.filter((item) => item.priority === 'URGENT' && !terminal[mode].includes(item.status)).length;
  const completed = items.filter((item) => terminal[mode][0] === item.status).length;

  const mutate = async (item: OpsItem, body: { status?: string; assignedStaffId?: string | null; blocksRoom?: boolean }) => {
    if (!canManage || busy.current) return;
    busy.current = true;
    setUpdating(item.id);
    setMutationError(null);
    try {
      const response = await fetch(`${base}/${mode}/${item.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(Array.isArray(failure?.message) ? failure.message.join(' ') : failure?.message ?? 'Operation failed.');
      }
      await load();
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      busy.current = false;
      setUpdating(null);
    }
  };

  const title = mode === 'housekeeping' ? 'Housekeeping' : 'Maintenance';
  const copy = mode === 'housekeeping' ? 'Cleaning operations synchronized with room readiness.' : 'Room issues tracked from detection to resolution.';
  const statuses = mode === 'housekeeping' ? ['OPEN', 'PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'ALL'] : ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'ALL'];

  return <section className="ops-center">
    <div className="requests-hero"><div><span className="panel-kicker">{t("OPERATIONS / ")}{t(title).toUpperCase()}</span><h2>{t(title)}</h2><p>{t(copy)}</p></div><button className="refresh-button" onClick={() => void load()} disabled={loading || !!updating}>{t("↻")}{t(loading ? t('Syncing') : t('Sync'))}</button></div>
    <div className="request-stats"><Stat label={t("Open")} value={String(items.filter((item) => !terminal[mode].includes(item.status)).length)} /><Stat label={t("Urgent")} value={String(urgent)} tone={urgent ? 'danger' : ''} /><Stat label={t("Completed")} value={String(completed)} /><Stat label={t("Source")} value="LIVE" tone="live" /></div>
    {mode === 'housekeeping' && <p className="operational-guidance" role="note">{t('Housekeeping work and guest requests have independent status. Completing this task does not close the guest request.')}</p>}<div className="request-toolbar"><div className="request-filters">{statuses.map((status) => <button key={status} className={filter === status ? 'selected' : ''} onClick={() => setFilter(status)}>{t(status.replace('_', ' '))}</button>)}</div><span className="queue-count">{visible.length}{t(" items ")}</span></div>
    {mutationError && <div className="request-error" role="alert">{t(mutationError)}</div>}
    {assignmentError && !loadError && <div className="request-error" role="alert">{t("Staff assignments are temporarily unavailable.")}<button className="refresh-button" disabled={loading || !!updating} onClick={() => void load()}>{t("Retry staff lookup")}</button></div>}
    {loading ? <div className="request-empty"><span className="loading-orb" /><strong>{t("Loading")}{title.toLowerCase()}</strong><span>{t("Reading live tenant operations...")}</span></div> : loadError ? <div className="request-empty" role="alert"><strong>{t(loadError)}</strong><button className="refresh-button" onClick={() => void load()}>{t("Retry")}</button></div> : visible.length === 0 ? <div className="request-empty"><span className="empty-mark">{t("✓")}</span><strong>{t("No work in this view")}</strong><span>{t("This operational queue is clear.")}</span></div> : <div className="ops-grid">{visible.map((item) => {
      const next = flows[mode][item.status];
      const eligible = assignees.filter(staff => !staff.propertyId || staff.propertyId === item.propertyId);
      return <article className={`ops-card priority-${item.priority.toLowerCase()}`} key={item.id}><div className="ops-card-head"><div><span className="request-priority">{t(item.priority)}</span><h3>{item.title}</h3></div><span className={`request-status ${item.status.toLowerCase()}`}><i /> {t(item.status.replace('_', ' '))}</span></div><p>{item.description ?? item.notes ?? 'No additional notes.'}</p><div className="request-meta"><span>{t("ROOM")}<b>{item.room.number}</b></span><span>{t("TYPE")}<b>{item.room.roomType?.name ?? 'Room'}</b></span><span>{t("PROPERTY")}<b>{item.property.name}</b></span><span>{t("ROOM BLOCK")}<b>{t(item.blocksRoom ? t('Blocking') : t('Non-blocking'))}</b></span><span>{t("ASSIGNED")}<b>{item.assignedStaff?.membership.user.name ?? (item.assignedTo ? `Legacy: ${item.assignedTo}` : t('Unassigned'))}</b></span></div>{canManage && !terminal[mode].includes(item.status) && <label className="ops-assignment">{t("Assigned staff")}<select aria-label={`${t('Assign')} ${item.title}`} value={item.assignedStaffId ?? ''} disabled={!!updating || assignmentError || (!eligible.length && !item.assignedStaffId)} onChange={event => void mutate(item, { assignedStaffId: event.target.value || null })}><option value="">{t("Unassigned")}</option>{item.assignedStaffId && !eligible.some(staff => staff.id === item.assignedStaffId) && <option value={item.assignedStaffId} disabled>{item.assignedStaff?.membership.user.name ?? 'Previous assignee'}{t("· unavailable")}</option>}{eligible.map(staff => <option key={staff.id} value={staff.id}>{staff.membership.user.name}</option>)}</select></label>}{canManage && !terminal[mode].includes(item.status) && <label className="ops-assignment">{t("Room readiness")}<select aria-label={`${t('Room blocking for')} ${item.title}`} value={String(item.blocksRoom)} disabled={!!updating} onChange={event => void mutate(item, { blocksRoom: event.target.value === 'true' })}><option value="true">{t("Blocks room")}</option><option value="false">{t("Does not block room")}</option></select></label>}{canManage && next && next !== 'ASSIGNED' ? <button className="advance-button ops-action" onClick={() => void mutate(item, { status: next })} disabled={!!updating}>{updating === item.id ? t('Updating...') : `${locale === 'es' ? t('Pasar a') : t('Move to')} ${t(next)}`}</button> : <span className="completed-label">{t(terminal[mode].includes(item.status) ? t('✓ Closed') : canManage ? eligible.length ? t('Choose staff to assign this work') : t('No eligible staff for this property') : t('Read only'))}</span>}</article>;
    })}</div>}
  </section>;
}

function Stat({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  const { t, locale } = useI18n();
  return <div className={`request-stat ${tone}`}><span>{t(label)}</span><strong>{value === 'LIVE' ? t('LIVE') : value}</strong></div>;
}
