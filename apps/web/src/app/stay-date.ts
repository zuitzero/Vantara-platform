// Reservations expose dates as UTC ISO strings. The hotel's calendar determines which day is today.
export function hotelCalendarDay(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-');
}

// Arrival/departure are hotel calendar dates carried in the API's UTC ISO fields.
// Keep their UTC calendar day, as the date-only front-desk form and Overview do;
// do not reinterpret them in the browser/property zone as event timestamps.
// Access expiry and request timestamps remain instants and do not use this helper.
export function formatStayDate(value: string, locale: string = 'es') {
  return new Intl.DateTimeFormat(locale === 'es' ? 'es-MX' : 'en', {
    dateStyle: 'medium', timeZone: 'UTC',
  }).format(new Date(value));
}
