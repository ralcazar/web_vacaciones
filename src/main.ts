import './styles.css';
import { calculateSummaryCounters, canAddTeleworkDay, defaultUseUntil, isRecurringHoliday, isWeekend, nextDayTypeCode, recurringHolidayName, TELEWORK_CODE, TELEWORK_MONTHLY_LIMIT } from './domain/calendar';
import { weekMonday } from './domain/jornada';
import type { CalendarEntry, DayType, HolidayScope, YearData } from './domain/models';
import type { CalendarRepository } from './repositories/CalendarRepository';
import { SupabaseCalendarRepository } from './repositories/SupabaseCalendarRepository';
import { SupabaseJornadaRepository } from './repositories/SupabaseJornadaRepository';
import { exportYear, importYear } from './services/jsonTransfer';
import { madridHolidayCoverage, mergeMadridHolidays } from './services/madridHolidays';
import { madridJanuaryCalendar, madridJanuaryNonTeachingDays, madridSchoolCoverage, madridSchoolNonTeachingDays, type SchoolNonTeachingDay } from './services/madridSchoolCalendar';
import { entriesOf, loadOrCreateYear, toConfig } from './services/yearService';
import { hasSupabaseConfig, supabase } from './services/supabase';
import { readCalendarRoute, renderJornada } from './views/jornada';

let repository: CalendarRepository;
let jornadaRepository: SupabaseJornadaRepository;
const currentYear = new Date().getFullYear();
let year = currentYear;
let data: YearData;
let priorYearData: YearData | null = null;
let view: 'calendar' | 'settings' = 'calendar';
let authenticated = false;
let routeId = 0;
const pendingCalendarWrites = new Map<string, Promise<void>>();
const pendingSettingsWrites = new Set<Promise<void>>();
const pendingAnnualLoads = new Map<number, Promise<YearData>>();
let schoolCalendarVisible = true;
const app = document.querySelector<HTMLDivElement>('#app')!;
const months = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const week = ['L','M','X','J','V','S','D'];
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
let userId: string | undefined;
let loadedUserId: string | undefined;

async function start() {
  if (!hasSupabaseConfig || !supabase) return renderMissingConfig();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return renderLogin();
  userId = session.user.id;
  repository = new SupabaseCalendarRepository(supabase);
  jornadaRepository = new SupabaseJornadaRepository(supabase);
  authenticated = true;
  await renderRoute();
}

function routeHref(calendarYear: number, monday?: string) {
  const url = new URL(location.href);
  url.searchParams.set('year', String(calendarYear));
  if (monday) url.searchParams.set('week', monday);
  else url.searchParams.delete('week');
  return url.pathname + url.search + url.hash;
}

async function signOut() {
  const result = await supabase?.auth.signOut();
  if (result?.error) return alert('No se pudo cerrar la sesión.');
  if (authenticated) clearSession();
}

function clearSession() {
  authenticated = false;
  userId = undefined;
  loadedUserId = undefined;
  routeId++;
  pendingAnnualLoads.clear();
  pendingCalendarWrites.clear();
  pendingSettingsWrites.clear();
  schoolCalendarVisible = true;
  view = 'calendar';
  renderLogin();
}

supabase?.auth.onAuthStateChange((_event, session) => {
  if (!authenticated || session?.user.id === userId) return;
  clearSession();
  if (session) setTimeout(() => { void start(); }, 0);
});

function getAnnualData(calendarYear: number) {
  const pending = pendingAnnualLoads.get(calendarYear);
  if (pending) return pending;
  const load = loadOrCreateYear(repository, calendarYear);
  pendingAnnualLoads.set(calendarYear, load);
  const clear = () => { if (pendingAnnualLoads.get(calendarYear) === load) pendingAnnualLoads.delete(calendarYear); };
  void load.then(clear, clear);
  return load;
}

function trackSettingsWrite(write: Promise<void>) {
  pendingSettingsWrites.add(write);
  const clear = () => { pendingSettingsWrites.delete(write); };
  void write.then(clear, clear);
  return write;
}

function waitForCalendarWrites() {
  return Promise.allSettled([...pendingCalendarWrites.values(), ...pendingSettingsWrites]);
}

async function renderRoute() {
  if (!authenticated) return;
  const id = ++routeId;
  const route = readCalendarRoute(new URL(location.href), currentYear);
  if (year !== route.year) schoolCalendarVisible = true;
  year = route.year;
  if (route.monday) {
    window.scrollTo(0, 0);
    view = 'calendar';
    await renderJornada(app, {
      year,
      monday: route.monday,
      calendar: repository,
      storage: jornadaRepository,
      href: routeHref,
      signOut,
      isCurrent: () => id === routeId,
      calendarReady: waitForCalendarWrites(),
    });
    return;
  }
  const scrollTop = readCalendarPosition(route.year)?.top ?? 0;
  app.innerHTML = '<main><p class="sync-note" role="status">Cargando el calendario…</p></main>';
  try {
    await waitForCalendarWrites();
    if (id !== routeId) return;
    const [annualData, previousData] = await Promise.all([
      getAnnualData(route.year),
      route.year > 1900 ? repository.getYear(route.year - 1) : Promise.resolve(null),
    ]);
    if (id !== routeId) return;
    data = annualData;
    priorYearData = previousData;
    loadedUserId = userId;
    render();
    window.scrollTo(0, scrollTop);
  } catch (error) {
    if (id === routeId) renderFatal(error);
  }
}

type CalendarPosition = { year: number; top: number };

function readCalendarPosition(calendarYear: number): CalendarPosition | undefined {
  const position: CalendarPosition | undefined = history.state?.calendarPosition;
  return position?.year === calendarYear ? position : undefined;
}

function navigate(href: string) {
  const from = readCalendarRoute(new URL(location.href), currentYear);
  const to = readCalendarRoute(new URL(href, location.href), currentYear);
  let calendarPosition = readCalendarPosition(from.year);
  if (!from.monday && app.querySelector('.calendar')) {
    calendarPosition = { year: from.year, top: window.scrollY };
    history.replaceState({ calendarPosition }, '');
  }
  history.pushState(from.year === to.year ? { calendarPosition } : null, '', href);
  void renderRoute();
}

history.scrollRestoration = 'manual';

window.addEventListener('popstate', () => { void renderRoute(); });
app.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-route]');
  if (!link || link.getAttribute('aria-disabled') === 'true') return;
  event.preventDefault();
  navigate(link.href);
});

function dateKey(calendarYear: number, month: number, day: number) { return `${calendarYear}-${String(month + 1).padStart(2,'0')}-${String(day).padStart(2,'0')}`; }
function weekLink(date: string) {
  const monday = weekMonday(date);
  return `<a class="calendar-week-link" data-route href="${esc(routeHref(year, monday))}" aria-label="Abrir jornada de la semana del ${monday}" title="Abrir jornada semanal">›</a>`;
}

function monthMarkup(calendarYear: number, month: number, schoolDays: ReadonlyMap<string, SchoolNonTeachingDay>, nextYearJanuary = false) {
  const first = new Date(calendarYear, month, 1); const count = new Date(calendarYear, month + 1, 0).getDate();
  const monthPrefix = `${calendarYear}-${String(month + 1).padStart(2, '0')}`;
  const teleworkDays = Object.entries(data.days).filter(([date, entry]) => date.startsWith(monthPrefix) && entry.code === TELEWORK_CODE && !isRecurringHoliday(date)).length;
  const januaryCalendar = nextYearJanuary ? madridJanuaryCalendar(calendarYear) : undefined;
  const blanks = (first.getDay() + 6) % 7; let cells = '<div class="week"><span title="Jornada semanal">Jor.</span>' + week.map(d => `<span>${d}</span>`).join('') + '</div><div class="days">';
  cells += weekLink(dateKey(calendarYear, month, 1));
  cells += '<i></i>'.repeat(blanks);
  for (let day = 1; day <= count; day++) {
    const date = dateKey(calendarYear, month, day);
    const recurringName = recurringHolidayName(date);
    const priorEntry = nextYearJanuary || recurringName || data.days[date] ? undefined : priorYearData?.days[date];
    const entry = recurringName ? undefined : data.days[date] ?? priorEntry;
    const holiday = (januaryCalendar?.holidays ?? data.holidays).find(h => h.date === date);
    const schoolOverlayDay = schoolDays.get(date);
    const weekend = isWeekend(date);
    if (day > 1 && (day - 1 + blanks) % 7 === 0) cells += weekLink(date);
    let label = ''; let accessibleLabel = ''; let style = ''; let cls = weekend ? 'weekend' : '';
    if (holiday) { cls += ` holiday holiday-${holiday.scope}`; label = holiday.name; accessibleLabel = holiday.name; }
    if (recurringName) { cls += ' holiday holiday-recurring'; label = recurringName; accessibleLabel = `${recurringName}, festivo fijo`; }
    if (entry) {
      const owner = priorEntry ? priorYearData : data;
      const type = owner?.dayTypes.find(t => t.code === entry.code);
      cls += priorEntry ? ' category previous-entitlement' : ' category';
      label = entry.code;
      accessibleLabel = `${type?.name ?? entry.code}${priorEntry ? `, saldo ${owner?.year}` : ''}`;
      style = `--entry:${type?.color ?? '#d97555'}`;
    }
    if (schoolOverlayDay) { cls += ' school-non-teaching'; accessibleLabel = `${accessibleLabel ? `${accessibleLabel}, ` : ''}${schoolOverlayDay.name}, no lectivo`; }
    cells += `<button class="day ${cls}" style="${style}" data-date="${date}" aria-label="${date}${accessibleLabel ? `, ${esc(accessibleLabel)}` : ''}"${recurringName || priorEntry ? ' disabled' : ''}><b>${day}</b>${label ? `<small>${esc(label)}</small>` : ''}</button>`;
  }
  const heading = nextYearJanuary ? `${months[month]} ${calendarYear}` : months[month];
  const detail = nextYearJanuary ? `Solo <strong>V60</strong> · saldo ${year}` : `Teletrabajo: <strong>${teleworkDays}</strong> ${teleworkDays === 1 ? 'día' : 'días'}`;
  const coverage = nextYearJanuary ? madridHolidayCoverage(calendarYear) : 'complete';
  const holidayNotice = coverage === 'partial' ? 'Festivos de enero parciales. Pendientes los de la Comunidad y Madrid capital.' : coverage === 'unavailable' ? 'Calendario oficial de festivos de enero pendiente.' : '';
  return `<article class="month ${nextYearJanuary ? 'next-year-month' : ''}"><div class="month-heading"><h3>${heading}</h3><span>${detail}</span></div>${cells}</div>${holidayNotice ? `<p class="month-notice">${holidayNotice}</p>` : ''}</article>`;
}
function countersMarkup() {
  const counters = calculateSummaryCounters(toConfig(data), entriesOf(data));
  if (!counters.length) return '<p class="muted">Añade códigos en Configuración.</p>';
  return `<div class="summary-table-wrap"><table class="summary-table"><thead><tr><th>Código</th><th>Días de saldo</th><th>Días restantes</th></tr></thead><tbody>${counters.map(c => `<tr class="${c.exceeded ? 'exceeded' : ''}"><td><span class="dot" style="background:${c.color ?? '#d97555'}"></span><strong>${esc(c.code)}</strong></td><td>${c.limit}</td><td>${c.remaining}</td></tr>`).join('')}</tbody></table></div>`;
}
function shell(content: string) {
  app.innerHTML = `<header><div><p class="eyebrow">MI CALENDARIO</p><h1>Calendario laboral</h1></div><div class="header-actions"><div class="year-picker"><button id="prev" aria-label="Año anterior">‹</button><strong>${year}</strong><button id="next" aria-label="Año siguiente">›</button></div><button id="logout" class="logout">Salir</button></div></header><nav><button data-view="calendar" class="${view === 'calendar' ? 'active':''}">Calendario</button><button data-view="settings" class="${view === 'settings' ? 'active':''}">Configuración</button></nav>${content}<div id="modal"></div>`;
  app.querySelector('#prev')!.addEventListener('click', () => changeYear(year - 1)); app.querySelector('#next')!.addEventListener('click', () => changeYear(year + 1));
  app.querySelector('#logout')!.addEventListener('click', signOut);
  app.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.onclick = () => { view = b.dataset.view as typeof view; render(); });
}
function render() {
  if (!authenticated || loadedUserId !== userId || data?.year !== year || readCalendarRoute(new URL(location.href), currentYear).monday) return;
  if (view === 'settings') return renderSettings();
  const schoolCoverage = madridSchoolCoverage(year);
  const nextJanuary = madridJanuaryNonTeachingDays(year + 1);
  const hasSchoolDays = schoolCoverage !== 'unavailable' || nextJanuary.length > 0;
  const showSchoolDays = hasSchoolDays && schoolCalendarVisible;
  const schoolDays = new Map((showSchoolDays ? [
    ...(schoolCoverage === 'unavailable' ? [] : madridSchoolNonTeachingDays(year)),
    ...nextJanuary,
  ] : []).map(day => [day.date, day]));
  const schoolNotice = schoolCoverage === 'partial' ? `Datos parciales de ${year}. Pendiente el calendario del curso ${year}/${String(year + 1).slice(-2)}.`
    : schoolCoverage === 'unavailable' ? (nextJanuary.length ? `Solo están disponibles los días publicados de enero de ${year + 1}.` : `No hay datos del calendario lectivo de Madrid para ${year}.`) : '';

  shell(`<main>
    <section class="summary"><div><p class="eyebrow">SALDOS ANUALES</p><h2>Tu año, de un vistazo</h2></div>${countersMarkup()}</section>
    <div class="calendar-tools">
      <button class="secondary school-calendar-button ${showSchoolDays ? 'active' : ''}" id="school-calendar" aria-pressed="${showSchoolDays}"${hasSchoolDays ? '' : ' disabled'}>${showSchoolDays ? 'Ocultar calendario lectivo' : 'Mostrar calendario lectivo de Madrid'}</button>
      ${schoolNotice ? `<p>${schoolNotice}</p>` : ''}
    </div>
    <section class="legend" aria-label="Leyenda">
      ${showSchoolDays ? '<span><i class="lg school-non-teaching"></i>Día no lectivo</span>' : ''}
      ${data.dayTypes.map(t => `<span><i class="lg" style="background:${t.color}"></i>${esc(t.name)}</span>`).join('')}
      <span><i class="lg holiday-national"></i>Festivo nacional</span>
      <span><i class="lg holiday-regional"></i>Comunidad de Madrid</span>
      <span><i class="lg holiday-local"></i>Ciudad de Madrid</span>
      <span><i class="lg holiday-recurring"></i>Festivo fijo</span>
      <span><i class="lg weekend"></i>Fin de semana</span>
    </section>
    <section class="calendar">${months.map((_, month) => monthMarkup(year, month, schoolDays)).join('')}${monthMarkup(year + 1, 0, schoolDays, true)}</section>
  </main>`);
  app.querySelector('#school-calendar')!.addEventListener('click', () => {
    schoolCalendarVisible = !schoolCalendarVisible;
    render();
    app.querySelector<HTMLElement>('#school-calendar')!.focus({ preventScroll: true });
  });
  app.querySelectorAll<HTMLButtonElement>('.day:not(:disabled)').forEach(b => b.onclick = () => cycleDay(b.dataset.date!));
}
async function cycleDay(date: string) {
  if (pendingCalendarWrites.has(date)) return;
  const activeData = data;
  const activeYear = year;
  const code = nextDayTypeCode(data.dayTypes, data.days[date]?.code, date, year);
  if (code === TELEWORK_CODE && !canAddTeleworkDay(entriesOf(data), date)) {
    alert(`No puedes añadir más de ${TELEWORK_MONTHLY_LIMIT} días de teletrabajo en un mismo mes.`);
    return;
  }
  const entry: CalendarEntry | undefined = code ? { date, type: 'category', code } : undefined;
  const write = entry ? repository.saveDay(entry, activeYear) : repository.deleteDay(date, activeYear);
  pendingCalendarWrites.set(date, write);
  try {
    await write;
    if (entry) activeData.days[date] = { type: 'category', code: entry.code };
    else delete activeData.days[date];
    if (activeData === data) render();
  } catch {
    alert('No se pudo guardar el cambio en el calendario.');
  } finally {
    pendingCalendarWrites.delete(date);
  }
}
function renderSettings() {
  if (!authenticated || loadedUserId !== userId || view !== 'settings' || data?.year !== year || readCalendarRoute(new URL(location.href), currentYear).monday) return;
  shell(`<main class="settings"><section><p class="eyebrow">CONFIGURACIÓN DE ${year}</p><h2>Tipos y saldos anuales</h2><p class="muted">Cada categoría tiene saldo, color y una fecha límite de uso. El orden determina la secuencia al marcar los días.</p><div class="list">${data.dayTypes.map((t,i) => `<div class="list-row"><i style="background:${t.color}"></i><div><strong>${esc(t.code)}</strong><small>${esc(t.name)} · Límite ${t.limit} · Uso hasta ${t.useUntil}${t.code === 'SI' ? ' · Desde el 16 de mayo' : ''}</small></div><span class="order-controls"><button data-move="up" data-index="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Subir ${esc(t.code)}">↑</button><button data-move="down" data-index="${i}" ${i === data.dayTypes.length - 1 ? 'disabled' : ''} aria-label="Bajar ${esc(t.code)}">↓</button></span><button data-edit="${i}">Editar</button><button class="danger" data-remove="${i}" aria-label="Eliminar">×</button></div>`).join('')}</div><button class="primary" id="add-code">+ Añadir categoría</button></section><section><p class="eyebrow">FESTIVOS</p><h2>Fechas no laborables</h2><p class="muted">El 24 y el 31 de diciembre son festivos fijos todos los años. Añade aquí el resto de festivos nacionales, autonómicos y de la ciudad.</p><div class="holiday-key"><span><i class="lg holiday-national"></i>España</span><span><i class="lg holiday-regional"></i>Comunidad</span><span><i class="lg holiday-local"></i>Madrid</span><span><i class="lg holiday-recurring"></i>Fijo</span></div><button class="primary import-holidays" id="import-holidays"${madridHolidayCoverage(year) === 'complete' ? '' : ' disabled'}>Incorporar festivos de ${year}</button>${madridHolidayCoverage(year) !== 'complete' ? '<p class="month-notice">El calendario oficial completo de Madrid capital está pendiente.</p>' : ''}<div class="list">${data.holidays.sort((a,b) => a.date.localeCompare(b.date)).map((h,i) => `<div class="list-row holiday-item holiday-${h.scope}"><i></i><div><strong>${h.date.slice(5)}</strong><small>${esc(h.name)} · ${scopeName(h.scope)}</small></div><button class="danger" data-remove-holiday="${i}">×</button></div>`).join('') || '<p class="muted">Todavía no hay festivos adicionales.</p>'}</div><button class="secondary" id="add-holiday">+ Añadir festivo manualmente</button></section><section><p class="eyebrow">COPIA DE SEGURIDAD</p><h2>Importar y exportar</h2><p class="muted">El JSON contiene todo el año y sirve como copia portable fuera de Supabase.</p><div class="actions"><button class="secondary" id="export">Exportar JSON</button><label class="button secondary">Importar JSON<input id="import" type="file" accept="application/json"></label></div><p class="sync-note">Tus cambios se guardan en Supabase y están protegidos por tu cuenta.</p></section></main>`);
  app.querySelector('#add-code')!.addEventListener('click', () => editCode()); app.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach(b => b.onclick = () => editCode(Number(b.dataset.edit)));
  app.querySelectorAll<HTMLButtonElement>('[data-move]').forEach(b => b.onclick = async () => { const from = Number(b.dataset.index); const to = b.dataset.move === 'up' ? from - 1 : from + 1; [data.dayTypes[from], data.dayTypes[to]] = [data.dayTypes[to]!, data.dayTypes[from]!]; await saveConfig(); renderSettings(); });
  app.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach(b => b.onclick = async () => { const type = data.dayTypes[Number(b.dataset.remove)]!; if (Object.values(data.days).some(d => d.code === type.code)) return alert('No puedes eliminar una categoría que tiene días asignados.'); data.dayTypes.splice(Number(b.dataset.remove),1); await saveConfig(); renderSettings(); });
  app.querySelector('#import-holidays')!.addEventListener('click', importMadridHolidays);
  app.querySelector('#add-holiday')!.addEventListener('click', addHoliday); app.querySelectorAll<HTMLButtonElement>('[data-remove-holiday]').forEach(b => b.onclick = async () => { data.holidays.splice(Number(b.dataset.removeHoliday),1); await trackSettingsWrite(repository.saveYear(data)); renderSettings(); });
  app.querySelector('#export')!.addEventListener('click', download); app.querySelector<HTMLInputElement>('#import')!.onchange = handleImport;
}
const scopeName = (s: HolidayScope) => ({national:'Nacional',regional:'Comunidad de Madrid',local:'Ciudad de Madrid'}[s]);
async function importMadridHolidays() {
  const activeData = data;
  try {
    const updated = { ...activeData, holidays: mergeMadridHolidays(activeData.holidays, activeData.year) };
    await trackSettingsWrite(repository.saveYear(updated));
    if (data === activeData) {
      data = updated;
      renderSettings();
    }
  } catch (error) {
    alert(error instanceof Error ? error.message : 'No se pudieron incorporar los festivos.');
  }
}
async function saveConfig() { await trackSettingsWrite(repository.saveYearConfig(toConfig(data))); }
function editCode(index?: number) {
  const old = index === undefined ? undefined : data.dayTypes[index]; const modal = app.querySelector<HTMLDivElement>('#modal')!;
  modal.innerHTML = `<div class="backdrop"><form class="sheet"><button type="button" class="close">×</button><h2>${old ? 'Editar' : 'Nuevo'} código</h2><label>Código<input name="code" maxlength="8" required value="${esc(old?.code ?? '')}"></label><label>Descripción<input name="name" required value="${esc(old?.name ?? '')}"></label><label>Límite anual<input name="limit" type="number" min="0" required value="${old?.limit ?? 1}"></label><label>Fecha límite de uso<input name="useUntil" type="date" min="${year}-01-01" max="${year + 1}-12-31" required value="${old?.useUntil ?? defaultUseUntil(year, '')}"></label><label>Color<input name="color" type="color" value="${old?.color ?? '#d97555'}"></label><button class="primary">Guardar</button></form></div>`;
  modal.querySelector('.close')!.addEventListener('click', () => modal.innerHTML = ''); modal.querySelector('form')!.onsubmit = async e => { e.preventDefault(); const form = new FormData(e.currentTarget as HTMLFormElement); const item: DayType = { code: String(form.get('code')).trim().toUpperCase(), name: String(form.get('name')).trim(), limit: Number(form.get('limit')), color: String(form.get('color')), useUntil: String(form.get('useUntil')) }; if (data.dayTypes.some((t,i) => t.code === item.code && i !== index)) return alert('Ese código ya existe.'); if (old && old.code !== item.code) Object.values(data.days).forEach(d => { if (d.code === old.code) d.code = item.code; }); if (index === undefined) data.dayTypes.push(item); else data.dayTypes[index] = item; await trackSettingsWrite(repository.saveYear(data)); renderSettings(); };
}
function addHoliday() { const date = prompt(`Fecha del festivo (${year}-MM-DD)`); if (!date) return; if (!date.startsWith(`${year}-`) || Number.isNaN(new Date(`${date}T12:00:00`).valueOf())) return alert('La fecha no pertenece al año seleccionado.'); const name = prompt('Nombre del festivo'); if (!name) return; const scope = prompt('Ámbito: national, regional o local','local') as HolidayScope; if (!['national','regional','local'].includes(scope)) return alert('Ámbito no válido.'); data.holidays.push({date,name,scope}); trackSettingsWrite(repository.saveYear(data)).then(renderSettings); }
function download() { const blob = new Blob([exportYear(data)], {type:'application/json'}); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `calendario-${year}.json`; a.click(); URL.revokeObjectURL(a.href); }
async function handleImport(e: Event) { const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return; try { const imported = importYear(await file.text()); const current = await repository.getYear(imported.year); const summary = `${imported.year}: ${imported.dayTypes.length} categorías, ${imported.holidays.length} festivos y ${Object.keys(imported.days).length} días.`; if (!confirm(`Archivo válido. ${summary}\n${current ? 'Ya existen datos de ese año. ¿Quieres sobrescribirlos?' : '¿Quieres importarlo?'}`)) return; await trackSettingsWrite(repository.saveYear(imported)); view = 'settings'; navigate(routeHref(imported.year)); } catch (err) { alert(err instanceof Error ? err.message : 'No se pudo importar.'); } }
function changeYear(next: number) {
  if (next >= 1900 && next <= 2200) navigate(routeHref(next));
}

function renderMissingConfig() {
  app.innerHTML = `<main class="auth-page"><section class="auth-card"><p class="eyebrow">CONFIGURACIÓN NECESARIA</p><h1>Conecta Supabase</h1><p>Crea un archivo <code>.env.local</code> a partir de <code>.env.example</code>, añade la URL y la clave pública <strong>anon</strong> de tu proyecto y vuelve a iniciar la aplicación.</p><p class="muted">No uses nunca la clave <code>service_role</code> en esta web.</p></section></main>`;
}

function renderLogin(message = '') {
  app.innerHTML = `<main class="auth-page"><form class="auth-card"><p class="eyebrow">ACCESO PROTEGIDO</p><h1>Tu calendario</h1><p class="muted">Entra con tu correo y contraseña. Si todavía no tienes acceso, crea tu usuario aquí.</p>${message ? `<p class="auth-message">${esc(message)}</p>` : ''}<label>Correo electrónico<input name="email" type="email" autocomplete="email" required></label><label>Contraseña<input name="password" type="password" minlength="12" autocomplete="current-password" required></label><button class="primary" name="action" value="login">Entrar</button><button class="secondary auth-secondary" name="action" value="signup">Crear cuenta</button></form></main>`;
  app.querySelector<HTMLFormElement>('form')!.onsubmit = async event => {
    event.preventDefault();
    const submitter = (event as SubmitEvent).submitter as HTMLButtonElement;
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const credentials = { email: String(form.get('email')), password: String(form.get('password')) };
    const result = submitter.value === 'signup' ? await supabase!.auth.signUp(credentials) : await supabase!.auth.signInWithPassword(credentials);
    if (result.error) return renderLogin(result.error.message);
    if (!result.data.session) return renderLogin('Cuenta creada. Revisa tu correo para confirmarla antes de entrar.');
    await start();
  };
}

function renderFatal(error: unknown) {
  const message = error instanceof Error ? error.message : 'No se pudo conectar con Supabase.';
  app.innerHTML = `<main class="auth-page"><section class="auth-card"><p class="eyebrow">ERROR DE CONEXIÓN</p><h1>No pudimos cargar tus datos</h1><p class="auth-message">${esc(message)}</p><p class="muted">Comprueba que ejecutaste la migración SQL y que las variables de entorno son correctas.</p><button class="primary" id="retry">Reintentar</button></section></main>`;
  app.querySelector('#retry')!.addEventListener('click', start);
}
start();
