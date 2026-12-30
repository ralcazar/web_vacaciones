import { HALF_LD_CODE, recurringHolidayName, TELEWORK_CODE } from '../domain/calendar';
import { calculateJornadaDay, defaultJornadaDay, weekDates, weekMonday, type JornadaDay } from '../domain/jornada';
import type { YearData } from '../domain/models';
import type { CalendarRepository } from '../repositories/CalendarRepository';
import type { JornadaRepository } from '../repositories/JornadaRepository';
import { madridHolidayCoverage, madridHolidays, madridJanuaryHolidays } from '../services/madridHolidays';

type DayStatus = { kind: 'office' | 'telework' | 'holiday' | 'leave' | 'half-leave'; label: string; short: string };
type JornadaOptions = {
  year: number;
  monday: string;
  calendar: CalendarRepository;
  storage: JornadaRepository;
  href: (year: number, monday?: string) => string;
  signOut: () => Promise<void>;
  isCurrent: () => boolean;
  calendarReady: Promise<unknown>;
};

const weekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const dateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const escape = (value: string) => value.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const dateObject = (date: string) => new Date(`${date}T12:00:00Z`);
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const duration = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
const fullAbsence = (status: DayStatus) => status.kind === 'holiday' || status.kind === 'leave';
const firstWeek = weekMonday('1900-01-01');
const lastWeek = weekMonday('2201-01-31');
const pendingSaves = new Map<string, Promise<void>>();
let readActiveWeek: (() => unknown) | undefined;
let readerRegistered = false;

function isAvailableWeek(monday: string): boolean {
  return monday >= firstWeek && monday <= lastWeek;
}

function registerWorkweekReader(read: () => unknown) {
  readActiveWeek = read;
  const context = (document as Document & { modelContext?: { registerTool(tool: object): unknown } }).modelContext;
  if (!context || readerRegistered) return;
  try {
    const registration = context.registerTool({
      name: 'read_workweek',
      title: 'Consultar jornada semanal',
      description: 'Consulta los horarios, tiempos efectivos y balance de la semana abierta.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute(input: unknown) {
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length) throw new Error('No se admiten parámetros.');
        return readActiveWeek?.();
      },
    });
    readerRegistered = true;
    void Promise.resolve(registration).catch(() => { readerRegistered = false; });
  } catch {
    // The calendar also works in browsers without the optional model context.
  }
}

export function shiftWeek(monday: string, weeks: number): string {
  const date = dateObject(monday);
  date.setUTCDate(date.getUTCDate() + 7 * weeks);
  return date.toISOString().slice(0, 10);
}

export function readCalendarRoute(url: URL, currentYear: number): { year: number; monday?: string } {
  const value = url.searchParams.get('week');
  const parsedMonday = value && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1900-01-01' && value <= '2201-02-04'
    && !Number.isNaN(dateObject(value).valueOf()) && dateObject(value).toISOString().slice(0, 10) === value
    ? weekMonday(value) : undefined;
  const monday = parsedMonday && isAvailableWeek(parsedMonday) ? parsedMonday : undefined;
  const year = Number(url.searchParams.get('year'));
  return {
    year: Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : Math.min(2200, monday ? Number(weekDates(monday)[3]!.slice(0, 4)) : currentYear),
    monday,
  };
}

export function calendarDayStatus(date: string, years: ReadonlyMap<number, YearData | null>): DayStatus {
  const calendarYear = Number(date.slice(0, 4));
  const current = years.get(calendarYear);
  const previous = years.get(calendarYear - 1);
  const holidays = current?.holidays ?? (madridHolidayCoverage(calendarYear) === 'complete' ? madridHolidays(calendarYear) : madridJanuaryHolidays(calendarYear));
  const holiday = recurringHolidayName(date) ?? holidays.find(holiday => holiday.date === date)?.name;
  if (holiday) return { kind: 'holiday', label: holiday, short: 'Fest.' };
  const entryYear = current?.days[date] ? current : previous;
  const code = entryYear?.days[date]?.code;
  if (!code) return { kind: 'office', label: 'Presencial', short: 'Pres.' };
  const label = entryYear?.dayTypes.find(type => type.code === code)?.name ?? code;
  if (code === TELEWORK_CODE) return { kind: 'telework', label: 'Teletrabajo', short: 'TT' };
  if (code === HALF_LD_CODE) return { kind: 'half-leave', label, short: '½ LD' };
  return { kind: 'leave', label, short: code };
}

async function getWeekStatuses(calendar: CalendarRepository, dates: string[]): Promise<DayStatus[]> {
  const years = new Set(dates.flatMap(date => {
    const year = Number(date.slice(0, 4));
    return [year, year - 1].filter(entitlementYear => entitlementYear >= 1900 && entitlementYear <= 2200);
  }));
  const records = new Map(await Promise.all([...years].map(async year => [year, await calendar.getYear(year)] as const)));
  return dates.map(date => calendarDayStatus(date, records));
}

function timeOptions(start: number, end: number, selected: number): string {
  const values = [];
  for (let minutes = start; minutes <= end; minutes += 15) values.push(minutes);
  return values.map(minutes => `<option value="${minutes}"${minutes === selected ? ' selected' : ''}>${clock(minutes)}</option>`).join('');
}

function dayMarkup(day: JornadaDay, status: DayStatus, index: number, locked: boolean): string {
  const weekday = weekdays[index]!;
  const absent = fullAbsence(status);
  const disabled = absent || locked ? ' disabled' : '';
  const shortWeekday = 'LMXJV'[index];
  return `<div class="jornada-row jornada-day-${status.kind}">
    <div class="jornada-day"><strong class="jornada-weekday">${weekday}</strong><strong class="jornada-weekday-short" aria-label="${weekday}">${shortWeekday}</strong><time datetime="${day.date}">${shortDateFormat.format(dateObject(day.date))}</time><small class="jornada-status-short" title="${escape(status.label)}" aria-label="${escape(status.label)}">${escape(status.short)}</small></div>
    <div class="jornada-calendar-status"><span class="jornada-status-label">${escape(status.label)}</span></div>
    <label class="jornada-check" title="Jornada intensiva"><input type="checkbox" data-index="${index}" data-field="intensive" aria-label="${weekday}: jornada intensiva"${day.required === 420 ? ' checked' : ''}${disabled}></label>
    <select data-index="${index}" data-field="start" aria-label="Entrada del ${weekday}"${disabled}>${timeOptions(450, 540, day.start)}</select>
    <select data-index="${index}" data-field="end" aria-label="Salida del ${weekday}"${disabled}>${timeOptions(840, 1200, day.end)}</select>
    <span class="jornada-telework" aria-label="${status.kind === 'telework' ? 'Teletrabajo' : 'Sin teletrabajo'}">${status.kind === 'telework' ? '✓' : '—'}</span>
    <select class="jornada-meal" data-index="${index}" data-field="meal" aria-label="Lugar para comer el ${weekday}"${disabled}><option value="" aria-label="Sin seleccionar"></option><option value="C" title="Comer en casa"${day.meal === 'C' ? ' selected' : ''}>C</option><option value="T" title="Comer en la oficina"${day.meal === 'T' ? ' selected' : ''}>T</option></select>
  </div>`;
}

function calculateWeek(days: JornadaDay[], statuses: DayStatus[]) {
  const rows = days.map((day, index) => {
    const status = statuses[index]!;
    const time = calculateJornadaDay(day, fullAbsence(status), status.kind === 'half-leave');
    return { day, time, status };
  });
  const total = rows.reduce((sum, { time }) => ({ worked: sum.worked + time.worked, effective: sum.effective + time.effective, required: sum.required + time.required }), { worked: 0, effective: 0, required: 0 });
  return { rows, total, balance: total.effective - total.required };
}

function totalsMarkup(days: JornadaDay[], statuses: DayStatus[]): string {
  const { rows, total, balance } = calculateWeek(days, statuses);
  return `<section class="summary jornada-summary" aria-label="Resumen semanal" aria-live="polite">
    <div><p>Tiempo efectivo</p><strong>${duration(total.effective)}</strong><progress max="${Math.max(total.required, 1)}" value="${Math.min(total.effective, total.required)}" aria-label="Tiempo efectivo respecto al exigido"></progress></div>
    <div><p>Tiempo exigido</p><strong>${duration(total.required)}</strong></div>
    <div class="jornada-balance${balance < 0 ? ' negative' : ''}"><strong>${balance === 0 ? 'Tiempo exigido cumplido' : `${balance < 0 ? 'Te faltan' : 'Te sobran'} ${duration(Math.abs(balance))}`}</strong></div>
  </section>
  <div class="jornada-table-wrap"><table class="jornada-table"><caption>Tiempos de la semana <span>Horas:minutos</span></caption>
    <thead><tr><th scope="col">Día</th><th scope="col">Trabajado</th><th scope="col">Efectivo</th><th scope="col">Exigido</th></tr></thead>
    <tbody>${rows.map(({ time }, index) => `<tr><th scope="row">${weekdays[index]}</th><td>${clock(time.worked)}</td><td>${clock(time.effective)}</td><td>${clock(time.required)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">Suma</th><td>${clock(total.worked)}</td><td>${clock(total.effective)}</td><td>${clock(total.required)}</td></tr></tfoot>
  </table></div>`;
}

export async function renderJornada(app: HTMLElement, options: JornadaOptions): Promise<void> {
  const { year, monday, calendar, storage, href, signOut, isCurrent, calendarReady } = options;
  const dates = weekDates(monday);
  const range = dateFormat.formatRange(dateObject(dates[0]!), dateObject(dates[dates.length - 1]!));
  const weekNav = (offset: number, label: string, arrow: string) => {
    const target = shiftWeek(monday, offset);
    return isAvailableWeek(target)
      ? `<a class="secondary" data-route href="${escape(href(year, target))}" aria-label="${label}">${arrow}</a>`
      : `<button class="secondary" disabled aria-label="${label}">${arrow}</button>`;
  };
  app.innerHTML = `<header><div><p class="eyebrow">MI CALENDARIO</p><h1>Jornada semanal</h1></div><button id="jornada-logout" class="logout">Salir</button></header>
    <main class="jornada">
      <div class="jornada-navigation">
        <a class="secondary" data-route href="${escape(href(year))}">← Calendario ${year}</a>
        <div class="jornada-week-nav">
          ${weekNav(-1, 'Semana anterior', '‹')}
          <h2 tabindex="-1">${escape(range)}</h2>
          ${weekNav(1, 'Semana siguiente', '›')}
        </div>
      </div>
      <section id="jornada-content" aria-busy="true"><p class="jornada-sync" role="status">Cargando la jornada y el calendario…</p></section>
    </main>`;
  app.querySelector<HTMLButtonElement>('#jornada-logout')!.onclick = () => { void signOut(); };
  app.querySelector<HTMLElement>('.jornada-week-nav h2')!.focus({ preventScroll: true });

  const content = app.querySelector<HTMLElement>('#jornada-content')!;
  let days: JornadaDay[];
  let statuses: DayStatus[];
  try {
    const pending = pendingSaves.get(monday);
    if (pending) await Promise.allSettled([pending]);
    if (!isCurrent()) return;
    const [saved, weekStatuses] = await Promise.all([storage.getWeek(monday), calendarReady.then(() => getWeekStatuses(calendar, dates))]);
    const byDate = new Map(saved.map(day => [day.date, day]));
    days = dates.map(date => byDate.get(date) ?? defaultJornadaDay(date));
    statuses = weekStatuses;
  } catch {
    if (!isCurrent()) return;
    content.setAttribute('aria-busy', 'false');
    content.innerHTML = '<p class="jornada-sync error" role="alert">No se pudo cargar la jornada o el calendario.</p><button class="secondary" id="jornada-reload">Reintentar</button>';
    content.querySelector<HTMLButtonElement>('#jornada-reload')!.onclick = () => { void renderJornada(app, options); };
    return;
  }
  if (!isCurrent()) return;

  content.setAttribute('aria-busy', 'false');
  content.innerHTML = `<section class="jornada-editor" aria-labelledby="jornada-schedule-title">
    <div class="jornada-section-heading"><h3 id="jornada-schedule-title">Horario semanal</h3><button class="secondary" id="jornada-reset">Restablecer semana</button></div>
    <div class="jornada-row jornada-columns" aria-hidden="true"><span>Día</span><span class="jornada-calendar-status">Calendario</span><span title="Jornada intensiva">I</span><span>Entrada</span><span>Salida</span><span title="Teletrabajo">TT</span><span>C/T</span></div>
    <div id="jornada-days"></div>
    <p class="jornada-legend">I: jornada intensiva · TT: teletrabajo · C: comer en casa · T: comer en la oficina</p>
    ${statuses.some(status => status.kind === 'half-leave') ? '<p class="jornada-legend">Con medio día de libre disposición se exige la mitad de la jornada. Registra el horario realmente trabajado.</p>' : ''}
    <div class="jornada-feedback"><p class="jornada-sync" id="jornada-sync" role="status"></p><div id="jornada-save-actions" class="actions" hidden><button class="secondary" id="jornada-retry-save">Reintentar</button><button class="secondary" id="jornada-dismiss-save">Descartar cambio</button></div></div>
  </section>
  <div id="jornada-totals"></div>
  <section class="jornada-rules" aria-label="Reglas de cálculo">
    <div><h3>Horario permitido</h3><p>Entrada de 07:30 a 09:00 y salida de 14:00 a 20:00, en pasos de 15 minutos.</p></div>
    <div><h3>Pausa automática</h3><p>Las primeras 7 horas cuentan completas. Durante la hora siguiente el contador efectivo se detiene y después vuelve a sumar.</p></div>
  </section>
  <dialog class="jornada-reset-dialog" id="jornada-dialog" aria-labelledby="jornada-reset-title" aria-describedby="jornada-reset-description">
    <h3 id="jornada-reset-title">¿Qué horario quieres restablecer?</h3>
    <p id="jornada-reset-description">Esta semana quedará con entrada 07:30, salida 14:30 y el lugar para comer en blanco.</p>
    <form method="dialog" class="actions">
      <button class="secondary" value="456">Normal · 7 h 36 min</button>
      <button class="secondary" value="420">Intensivo · 7 h</button>
      <button class="secondary" value="cancel" autofocus>Cancelar</button>
    </form>
  </dialog>`;

  const dayList = content.querySelector<HTMLElement>('#jornada-days')!;
  const totals = content.querySelector<HTMLElement>('#jornada-totals')!;
  const sync = content.querySelector<HTMLElement>('#jornada-sync')!;
  const saveActions = content.querySelector<HTMLElement>('#jornada-save-actions')!;
  const reset = content.querySelector<HTMLButtonElement>('#jornada-reset')!;
  const dialog = content.querySelector<HTMLDialogElement>('#jornada-dialog')!;
  type SaveAttempt = { days: JornadaDay[]; persist: () => Promise<void> };
  let failed: SaveAttempt | undefined;
  let saving = false;

  function setStatus(message: string, error = false) {
    sync.textContent = message;
    sync.classList.toggle('error', error);
    saveActions.hidden = !failed;
  }

  function updateSchedule() {
    dayList.innerHTML = days.map((day, index) => dayMarkup(day, statuses[index]!, index, saving || Boolean(failed))).join('');
    reset.disabled = saving || Boolean(failed);
    totals.innerHTML = totalsMarkup(days, statuses);
  }

  async function save(change: SaveAttempt, focusSelector?: string) {
    if (!isCurrent()) return;
    failed = undefined;
    saving = true;
    setStatus('Guardando en Supabase…');
    reset.disabled = true;
    dayList.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach(control => { control.disabled = true; });
    const write = Promise.resolve().then(change.persist);
    pendingSaves.set(monday, write);
    try {
      await write;
      if (!isCurrent()) return;
      days = change.days;
      setStatus('Cambios guardados en Supabase.');
    } catch {
      if (!isCurrent()) return;
      failed = change;
      setStatus('No se pudo guardar el cambio. Puedes reintentarlo o descartarlo.', true);
    } finally {
      if (pendingSaves.get(monday) === write) pendingSaves.delete(monday);
    }
    saving = false;
    updateSchedule();
    if (failed) saveActions.querySelector<HTMLButtonElement>('#jornada-retry-save')!.focus();
    else if (focusSelector) content.querySelector<HTMLElement>(focusSelector)?.focus();
  }

  dayList.onchange = event => {
    if (saving || failed) return;
    const control = event.target as HTMLInputElement | HTMLSelectElement;
    const index = Number(control.dataset.index);
    const field = control.dataset.field;
    const currentDay = days[index];
    if (!currentDay || fullAbsence(statuses[index]!)) return;
    const day = { ...currentDay };
    switch (field) {
      case 'intensive': day.required = (control as HTMLInputElement).checked ? 420 : 456; break;
      case 'start': day.start = Number(control.value); break;
      case 'end': day.end = Number(control.value); break;
      case 'meal': day.meal = control.value === 'C' || control.value === 'T' ? control.value : ''; break;
      default: return;
    }
    void save({ days: days.map((item, position) => position === index ? day : item), persist: () => storage.saveDay(day) }, `[data-index="${index}"][data-field="${field}"]`);
  };

  reset.onclick = () => {
    dialog.returnValue = 'cancel';
    dialog.showModal();
  };
  dialog.onclose = () => {
    const required = Number(dialog.returnValue);
    if (required !== 420 && required !== 456) return;
    const nextDays = dates.map(date => defaultJornadaDay(date, required));
    void save({ days: nextDays, persist: () => storage.saveWeek(nextDays) }, '#jornada-reset');
  };
  dialog.oncancel = () => { dialog.returnValue = 'cancel'; };
  content.querySelector<HTMLButtonElement>('#jornada-retry-save')!.onclick = () => {
    if (failed) void save(failed, '#jornada-reset');
  };
  content.querySelector<HTMLButtonElement>('#jornada-dismiss-save')!.onclick = () => {
    failed = undefined;
    setStatus('Cambio descartado.');
    updateSchedule();
    reset.focus();
  };
  updateSchedule();
  setStatus('Los cambios se guardan en Supabase.');
  registerWorkweekReader(() => {
    if (!isCurrent()) throw new Error('Abre una semana para consultar la jornada.');
    const { rows, total, balance } = calculateWeek(days, statuses);
    return {
      days: rows.map(({ day, time, status }, index) => ({
        ...day,
        day: weekdays[index],
        absent: fullAbsence(status),
        telework: status.kind === 'telework',
        mealBde: day.meal,
        lunchBde: day.meal === 'T',
        worked: time.worked,
        effective: time.effective,
        effectiveRequired: time.required,
        status: status.label,
      })),
      ...total,
      balance,
      unit: 'minutes',
    };
  });
}
