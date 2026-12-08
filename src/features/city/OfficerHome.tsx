// City Officer dashboard (municipal corporation / Smart City SPV): aggregated,
// anonymised data only. Ward map, outcome split, volume over time, city
// impact totals (ESTIMATES) and citizen reports with "action taken".
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconBuildingFactory2, IconCheck, IconCoin, IconFlame, IconLeaf, IconPhoto, IconRecycle, IconRefresh, IconScale,
  IconTrash, IconUsers, type Icon,
} from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { ErrorBox, Loading } from '../../components/States';
import { CityMap } from '../../components/CityMap';
import { HBars, StackedBar, TimeBars } from '../../components/Charts';
import { useQuery } from '../../lib/useQuery';
import { logError } from '../../lib/errors';
import { useCategories, useLocalName } from '../../lib/reference';
import { formatInr, formatKg, timeAgo } from '../../lib/format';
import { cityDashboard, type CityDashboard } from '../../lib/city';
import { listReports, markActionTaken, reportPhotoUrl, type CitizenReport } from '../../lib/reports';
import { IMPACT_UPDATED } from '../../shared/impact';

const WINDOWS: { days: number | null; k: string }[] = [
  { days: 30, k: 'officer.days30' },
  { days: 90, k: 'officer.days90' },
  { days: null, k: 'officer.allTime' },
];

function Kpi({ icon: I, value, label, note }: { icon: Icon; value: string; label: string; note?: string }) {
  return (
    <div className="kpi">
      <span className="icon-tile" aria-hidden="true" style={{ width: 36, height: 36, marginBottom: 6 }}><I size={20} /></span>
      <div className="value">{value}</div>
      <div className="label">{label}</div>
      {note && <div className="label">{note}</div>}
    </div>
  );
}

export function OfficerHome() {
  const { t, i18n } = useTranslation();
  const [days, setDays] = useState<number | null>(90);
  const dash = useQuery(() => cityDashboard(days), [days]);
  const reports = useQuery(listReports, []);
  const categories = useCategories();
  const localName = useLocalName();
  const [selected, setSelected] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  const d = dash.data;
  const wardName = (id: string | null) => {
    const w = d?.wards.find((x) => x.id === id);
    return w ? localName(w) : t('officer.unknownWard');
  };

  const visibleReports = useMemo(() => {
    if (!reports.data) return [];
    const since = days === null ? 0 : Date.now() - days * 86_400_000;
    return reports.data.filter((r) => new Date(r.created_at).getTime() >= since && (showResolved || r.status === 'open'));
  }, [reports.data, days, showResolved]);

  return (
    <Screen kind="data">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ margin: 0 }}>{t('officer.title')}</h1>
          <p className="helper" style={{ margin: 0 }}>{t('officer.subtitle')}</p>
        </div>
        <div className="seg-btns" role="group" aria-label={t('officer.window')}>
          {WINDOWS.map((w) => (
            <button key={w.k} type="button" aria-pressed={days === w.days} onClick={() => setDays(w.days)}>{t(w.k)}</button>
          ))}
        </div>
      </div>

      {dash.loading && <Loading />}
      {dash.error !== null && <ErrorBox error={dash.error} onRetry={dash.reload} />}

      {d && (
        <>
          <section className="stack" aria-labelledby="impact-h">
            <h2 id="impact-h" style={{ margin: 0 }}>{t('officer.impactTitle')}</h2>
            <div className="kpis">
              <Kpi icon={IconScale} value={`${formatKg(d.totals.kg_formal)} kg`} label={t('officer.kgFormal')}
                note={t('officer.ofTotal', { kg: formatKg(d.totals.weight_kg) })} />
              <Kpi icon={IconRecycle} value={`${formatKg(d.totals.materials_kg)} kg`} label={t('officer.materials')} />
              <Kpi icon={IconLeaf} value={`${formatKg(d.totals.co2e_kg)} kg`} label={t('officer.co2e')} />
              <Kpi icon={IconFlame} value={`${formatKg(d.totals.cable_unburnt_kg)} kg`} label={t('officer.cable')} />
              <Kpi icon={IconRefresh} value={String(d.totals.devices_repaired_reused)} label={t('officer.repaired')} />
              <Kpi icon={IconCoin} value={formatInr(d.totals.paid_to_workers_inr)} label={t('officer.paid')} />
              <Kpi icon={IconUsers} value={String(d.totals.workers)} label={t('officer.workers')} />
            </div>
            <p className="helper" style={{ margin: 0 }}>{t('officer.estimateNote', { date: IMPACT_UPDATED })}</p>
          </section>

          <section className="card stack" aria-labelledby="map-h">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 id="map-h" style={{ margin: 0 }}>{t('officer.mapTitle')}</h2>
              <label className="row" style={{ gap: 6, fontSize: 15 }}>
                <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />
                {t('officer.showResolved')}
              </label>
            </div>
            <div className="map-legend">
              <span><span className="dot" aria-hidden="true" />{t('officer.legendLots')}</span>
              <span><span className="pin" aria-hidden="true" />{t('officer.legendOpen')}</span>
              {showResolved && <span><span className="pin pin-muted" aria-hidden="true" />{t('officer.legendResolved')}</span>}
            </div>
            <CityMap
              cells={d.cells}
              reports={visibleReports.map((r) => ({
                id: r.id, lat: r.lat, lng: r.lng, open: r.status === 'open',
                label: `${t(`report.${r.kind}`)} · ${wardName(r.ward_id)}`,
              }))}
              onReportClick={(id) => {
                setSelected(id);
                document.getElementById(`report-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              label={t('officer.mapTitle')}
              fitData
            />
            <p className="helper" style={{ margin: 0 }}>
              {t('officer.privacy', { km: (d.privacy.cell_deg * 111).toFixed(1), n: d.privacy.min_sellers_per_cell, hidden: d.cells_hidden_lots })}
            </p>
          </section>

          <div className="panel-grid">
            <section className="card stack" aria-labelledby="out-h">
              <h2 id="out-h" style={{ margin: 0 }}>{t('officer.outcomesTitle')}</h2>
              <Outcomes d={d} />
            </section>
            <section className="card stack" aria-labelledby="cat-h">
              <h2 id="cat-h" style={{ margin: 0 }}>{t('officer.byCategory')}</h2>
              <HBars unit="kg" rows={d.by_category.map((c) => ({
                key: c.category, value: Number(c.kg),
                label: localName(categories.data?.find((x) => x.slug === c.category), c.category),
              }))} />
            </section>
          </div>

          <section className="card stack" aria-labelledby="time-h">
            <h2 id="time-h" style={{ margin: 0 }}>{t('officer.overTime')}</h2>
            <Weekly d={d} lang={i18n.language} />
          </section>

          <section className="stack" aria-labelledby="ward-h">
            <h2 id="ward-h" style={{ margin: 0 }}>{t('officer.wardsTitle')}</h2>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">{t('officer.colWard')}</th>
                    <th scope="col" className="num">{t('officer.colLots')}</th>
                    <th scope="col" className="num">{t('officer.colKg')}</th>
                    <th scope="col" className="num">{t('officer.colFormal')}</th>
                    <th scope="col" className="num">{t('officer.colCable')}</th>
                    <th scope="col" className="num">{t('officer.colReports')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.wards.map((w) => (
                    <tr key={w.id}>
                      <td>{localName(w)}</td>
                      <td className="num">{w.lots}</td>
                      <td className="num">{formatKg(w.kg)}</td>
                      <td className="num">{Number(w.kg) > 0 ? `${Math.round((100 * Number(w.kg_formal)) / Number(w.kg))}%` : '–'}</td>
                      <td className="num">{formatKg(w.cable_unburnt_kg)}</td>
                      <td className="num" style={w.open_reports > 0 ? { color: 'var(--red)', fontWeight: 700 } : undefined}>{w.open_reports}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="helper" style={{ margin: 0 }}>{t('officer.wardNote')}</p>
          </section>
        </>
      )}

      <section className="stack" aria-labelledby="rep-h">
        <h2 id="rep-h" style={{ margin: 0 }}>{t('officer.reportsTitle')}</h2>
        {reports.loading && <Loading />}
        {reports.error !== null && <ErrorBox error={reports.error} onRetry={reports.reload} />}
        {reports.data && visibleReports.length === 0 && <p className="muted">{t('officer.noReports')}</p>}
        {visibleReports.map((r) => (
          <ReportCard key={r.id} r={r} ward={wardName(r.ward_id)} lang={i18n.language} highlighted={selected === r.id}
            onDone={() => { reports.reload(); dash.reload(); }} />
        ))}
      </section>
    </Screen>
  );
}

function Outcomes({ d }: { d: CityDashboard }) {
  const { t } = useTranslation();
  const o = d.outcomes;
  const seg = (key: 'repaired_reused' | 'recycled' | 'unresolved', cls: string) => ({
    key, className: cls, value: o[key].lots, label: t(`officer.out_${key}`),
    detail: t('officer.lotsKg', { lots: o[key].lots, kg: formatKg(o[key].kg) }),
  });
  return (
    <StackedBar label={t('officer.outcomesTitle')} segments={[
      seg('repaired_reused', 'out-repaired'), seg('recycled', 'out-recycled'), seg('unresolved', 'out-unresolved'),
    ]} />
  );
}

function Weekly({ d, lang }: { d: CityDashboard; lang: string }) {
  const { t } = useTranslation();
  const byWeek = new Map<string, number>();
  for (const w of d.weekly) byWeek.set(w.week, (byWeek.get(w.week) ?? 0) + Number(w.kg));
  const weeks = [...byWeek.keys()].sort();
  const fmt = new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' });
  const every = Math.max(1, Math.ceil(weeks.length / 8));
  const points = weeks.map((w, i) => ({
    x: w, y: Math.round((byWeek.get(w) ?? 0) * 10) / 10, tick: i % every === 0 ? fmt.format(new Date(w)) : undefined,
  }));
  if (points.length === 0) return <p className="muted">{t('officer.noData')}</p>;
  return <TimeBars points={points} unit="kg" label={t('officer.overTime')} />;
}

function ReportCard({ r, ward, lang, highlighted, onDone }: {
  r: CitizenReport; ward: string; lang: string; highlighted: boolean; onDone: () => void;
}) {
  const { t } = useTranslation();
  const [acting, setActing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const KindIcon = r.kind === 'burning' ? IconFlame : IconTrash;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await markActionTaken(r.id, note);
      onDone();
    } catch (e) {
      logError('mark report', e);
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const showPhoto = async () => {
    try {
      setPhoto(await reportPhotoUrl(r.photo_path!));
    } catch (e) {
      logError('report photo', e);
      setError(e);
    }
  };

  return (
    <article id={`report-${r.id}`} className="card stack" style={{ gap: 8, ...(highlighted ? { outline: '3px solid var(--marigold)', outlineOffset: 2 } : {}) }}>
      <div className="row">
        <span className={`chip ${r.status === 'open' ? 'chip-red' : 'chip-green'}`}>
          <KindIcon size={16} aria-hidden="true" /> {t(`report.${r.kind}`)}
        </span>
        <strong>{ward}</strong>
        <span className="helper">{timeAgo(r.created_at, lang)}</span>
        <span className="spacer" />
        <span className={`chip ${r.status === 'open' ? 'chip-marigold' : 'chip-green'}`}>{t(`officer.status_${r.status}`)}</span>
      </div>
      {r.note && <p style={{ margin: 0 }}>{r.note}</p>}
      {r.photo_path && !photo && (
        <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={() => void showPhoto()}>
          <IconPhoto size={18} aria-hidden="true" /> {t('officer.viewPhoto')}
        </button>
      )}
      {photo && <img src={photo} alt={t('report.photoAlt')} className="report-photo" />}
      {r.status === 'action_taken' && r.action_note && (
        <p className="helper" style={{ margin: 0 }}>
          <IconCheck size={16} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> {r.action_note}
          {r.acted_at && ` · ${timeAgo(r.acted_at, lang)}`}
        </p>
      )}
      {r.status === 'open' && !acting && (
        <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => setActing(true)}>
          <IconBuildingFactory2 size={18} aria-hidden="true" /> {t('officer.markAction')}
        </button>
      )}
      {r.status === 'open' && acting && (
        <div className="stack" style={{ gap: 8 }}>
          <label htmlFor={`note-${r.id}`} style={{ fontWeight: 600 }}>{t('officer.actionNote')}</label>
          <input id={`note-${r.id}`} className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder={t('officer.actionPlaceholder')} />
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy || note.trim() === ''} onClick={() => void save()}>
              <IconCheck size={18} aria-hidden="true" /> {busy ? t('officer.saving') : t('officer.saveAction')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setActing(false)}>{t('lot.cancel')}</button>
          </div>
        </div>
      )}
      {error !== null && <ErrorBox error={error} />}
    </article>
  );
}
