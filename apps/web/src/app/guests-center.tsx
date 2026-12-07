'use client';
import { useI18n } from "./i18n";

import { useCallback, useEffect, useRef, useState } from 'react';
import './guests-center.css';
import { FrontDeskForm } from './front-desk-forms';

type GuestStatus = 'ACTIVE' | 'INACTIVE';
type ReservationContext = {
  id: string;
  status: 'PENDING' | 'CONFIRMED' | 'CHECKED_IN';
  confirmationCode: string;
  checkIn: string;
  checkOut: string;
  property: { name: string };
  room: { number: string } | null;
  roomType: { name: string };
};
type Guest = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: GuestStatus;
  property: { name: string } | null;
  room: { number: string; roomType: { name: string } } | null;
  reservations?: ReservationContext[];
};

const dateFormatter = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Date unavailable' : dateFormatter.format(parsed);
}
function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
function matchesSearch(guest: Guest, query: string) {
  const search = normalize(query);
  if (!search) return true;
  const fields = [`${guest.firstName} ${guest.lastName}`, guest.email ?? '', guest.phone ?? ''];
  if (fields.some(value => normalize(value).includes(search))) return true;
  const digits = search.replace(/\D/g, '');
  return digits.length > 0 && /^[+\d\s().-]+$/.test(search)
    && (guest.phone ?? '').replace(/\D/g, '').includes(digits);
}

export function GuestsCenter({ base, canManage, onReserve }: { base: string; canManage: boolean; onReserve: (guestId: string) => void }) {
  const { t, locale } = useI18n();
  const [creating, setCreating] = useState(false);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<GuestStatus | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const request = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`${base}/guests`, {
        credentials: 'include', cache: 'no-store', signal: abort.signal,
      });
      if (!response.ok) {
        throw new Error(response.status === 403
          ? 'You do not have permission to read guests in this workspace.'
          : response.status === 401 ? 'Your session is unavailable. Sign in to load guests.'
          : `Unable to load guests (${response.status}).`);
      }
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('Invalid guest response.');
      if (request === generation.current) setGuests(data);
    } catch (failure) {
      if (!abort.signal.aborted && request === generation.current) {
        setError(failure instanceof Error ? failure.message : 'Unable to load guests.');
      }
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    void load();
    return () => { generation.current++; controller.current?.abort(); };
  }, [load]);

  const visible = guests.filter(guest => (filter === 'ALL' || guest.status === filter) && matchesSearch(guest, query));
  const clearFilters = () => { setQuery(''); setFilter('ALL'); };

  return <section className="guests-center" aria-busy={loading}>
    <div className="requests-hero">
      <div><span className="panel-kicker">{t("HOTEL OPERATIONS / FRONT DESK")}</span><h2>{t("Guests / Front Desk")}</h2><p>{t("Guest identity, assigned rooms and current or scheduled stays.")}</p></div>
      <div className="front-desk-actions">{canManage && <button className="advance-button" onClick={() => setCreating(true)}>{t("Create guest")}</button>}<button className="refresh-button" disabled={loading} onClick={() => void load()}>{loading ? t('Syncing…') : t('Refresh')}</button></div>
    </div>
    {creating && canManage && <FrontDeskForm base={base} mode="guest" onCancel={() => setCreating(false)} onSaved={async guestId => { setCreating(false); clearFilters(); await load(); onReserve(guestId); }} />}
    <div className="guest-toolbar">
      <div className="guest-search"><label htmlFor="guest-search">{t("Search guests")}</label><input id="guest-search" type="search" autoComplete="off" placeholder={t("Name, email or phone")} value={query} onChange={event => setQuery(event.target.value)} /></div>
      <div className="guest-filter"><label htmlFor="guest-status">{t("Guest record status")}</label><select id="guest-status" value={filter} onChange={event => setFilter(event.target.value as GuestStatus | 'ALL')}>
        <option value="ALL">{t("All statuses")}</option><option value="ACTIVE">{t("ACTIVE")}</option><option value="INACTIVE">{t("INACTIVE")}</option>
      </select></div>
      {!loading && !error && <span className="queue-count" role="status">{visible.length}{t("of")}{guests.length}{t(" guests ")}</span>}
    </div>
    <p className="guest-status-note">{t("ACTIVE / INACTIVE describes the guest record. CHECKED IN identifies a current reservation stay.")}</p>
    {loading ? <div className="request-empty" role="status"><span className="loading-orb" /><strong>{t("Loading guests")}</strong><span>{t("Retrieving hotel guest and stay context…")}</span></div>
      : error ? <div className="request-empty" role="alert"><strong>{t("Guests unavailable")}</strong><span>{t(error)}</span><button className="refresh-button" onClick={() => void load()}>{t("Retry")}</button></div>
      : guests.length === 0 ? <div className="request-empty"><strong>{t("No guests recorded")}</strong><span>{t("This hotel has no guest records yet.")}</span></div>
      : visible.length === 0 ? <div className="request-empty"><strong>{t("No matching guests")}</strong><span>{t("Try another name, email, phone or status.")}</span><button className="refresh-button" onClick={clearFilters}>{t("Clear search and filters")}</button></div>
      : <div className="request-list">{visible.map(guest => <GuestCard guest={guest} key={guest.id} onReserve={canManage ? onReserve : undefined} />)}</div>}
  </section>;
}

function GuestCard({ guest, onReserve }: { guest: Guest; onReserve?: (guestId: string) => void }) {
  const { t, locale } = useI18n();
  const currentStays = guest.reservations?.filter(reservation => reservation.status === 'CHECKED_IN') ?? [];
  const scheduledStays = guest.reservations?.filter(reservation => reservation.status !== 'CHECKED_IN') ?? [];
  const stays = [...currentStays, ...scheduledStays];
  return <article className="request-card guest-card">
    <div className="request-card-main">
      <div className="guest-card-heading"><h3>{guest.firstName} {guest.lastName}</h3><span className={`guest-record-status ${guest.status.toLowerCase()}`}>{guest.status}</span>
        <span className="guest-stay-status">{currentStays.length > 0 ? t('CHECKED IN') : t('No checked-in reservation')}</span></div>
      <dl className="guest-context">
        <div><dt>{t("Email")}</dt><dd>{guest.email || 'Not provided'}</dd></div>
        <div><dt>{t("Phone")}</dt><dd>{guest.phone || 'Not provided'}</dd></div>
        <div><dt>{t("Current room assignment")}</dt><dd>{guest.room ? `Room ${guest.room.number} · ${guest.room.roomType.name}` : t('No room assigned')}</dd></div>
        <div><dt>{t("Associated property")}</dt><dd>{guest.property?.name ?? 'No property associated'}</dd></div>
      </dl>
      {onReserve && <button className="advance-button" onClick={() => onReserve(guest.id)}>{t("Create reservation")}</button>}
      <div className="guest-reservations">
        <h4>{t("Current / scheduled reservations")}</h4>
        {guest.reservations === undefined ? <p>{t("Reservation context unavailable. Refresh after the API is updated.")}</p>
          : stays.length === 0 ? <p>{t("No current or upcoming reservation.")}</p>
          : stays.map(reservation => <div className="guest-reservation" key={reservation.id}>
            <div className="guest-reservation-heading"><strong>{reservation.confirmationCode}</strong><span>{t(reservation.status.replaceAll('_', ' '))}</span></div>
            <dl className="guest-context">
              <div><dt>{t("Arrival")}</dt><dd>{date(reservation.checkIn)}</dd></div><div><dt>{t("Departure")}</dt><dd>{date(reservation.checkOut)}</dd></div>
              <div><dt>{t("Reservation room / type")}</dt><dd>{reservation.room ? `${t('Room')} ${reservation.room.number}` : t('Unassigned')}{t("·")}{reservation.roomType.name}</dd></div>
              <div><dt>{t("Reservation property")}</dt><dd>{reservation.property.name}</dd></div>
            </dl>
          </div>)}
      </div>
    </div>
  </article>;
}
