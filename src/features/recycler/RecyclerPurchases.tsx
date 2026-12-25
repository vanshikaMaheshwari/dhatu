// Purchased lots + CSV export for EPR / CPCB procurement reporting.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCertificate, IconFileSpreadsheet, IconFileTypePdf } from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { ErrorBox, Loading } from '../../components/States';
import { CategoryIcon } from '../../components/CategoryIcon';
import { useQuery } from '../../lib/useQuery';
import { logError } from '../../lib/errors';
import { useCategories, useLocalName } from '../../lib/reference';
import { formatInr, formatKg, shortHash } from '../../lib/format';
import { eprPurchases, tradeReceipt } from '../../lib/trading';
import { buildReceiptPdf, downloadBlob, receiptFileName } from '../../lib/receipt';
import { eprCsv } from '../../shared/csv';
import { RecyclerNav } from './RecyclerNav';
import { PickupList } from './PickupList';

export function RecyclerPurchases() {
  const { t } = useTranslation();
  const categories = useCategories();
  const localName = useLocalName();
  const rows = useQuery(() => eprPurchases(), []);
  const [busyLot, setBusyLot] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const exportCsv = () => {
    if (!rows.data) return;
    const blob = new Blob([eprCsv(rows.data)], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `dhatu-epr-purchases-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const receipt = async (lotId: string) => {
    setBusyLot(lotId);
    setError(null);
    try {
      const r = await tradeReceipt(lotId);
      downloadBlob(await buildReceiptPdf(r), receiptFileName(r));
    } catch (e) {
      logError('receipt', e);
      setError(e);
    } finally {
      setBusyLot(null);
    }
  };

  return (
    <Screen kind="data">
      <h1 style={{ margin: 0 }}>{t('recycler.purchasesTitle')}</h1>
      <RecyclerNav />

      <PickupList />

      <h2 style={{ margin: 0 }}>{t('pickup.purchasesTitle')}</h2>

      <div className="row">
        <button type="button" className="btn btn-primary" onClick={exportCsv} disabled={!rows.data || rows.data.length === 0}>
          <IconFileSpreadsheet size={20} aria-hidden="true" />
          {t('recycler.exportCsv')}
        </button>
        <span className="helper">{t('recycler.exportHelp')}</span>
      </div>

      {error !== null && <ErrorBox error={error} />}
      {rows.loading && <Loading />}
      {rows.error !== null && <ErrorBox error={rows.error} onRetry={rows.reload} />}
      {rows.data && rows.data.length === 0 && <p className="muted">{t('recycler.noPurchases')}</p>}

      {rows.data && rows.data.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">{t('recycler.colDate')}</th>
                <th scope="col">{t('recycler.colLot')}</th>
                <th scope="col">{t('recycler.colWard')}</th>
                <th scope="col" className="num">{t('recycler.colWeight')}</th>
                <th scope="col" className="num">{t('recycler.colPrice')}</th>
                <th scope="col">{t('recycler.seller')}</th>
                <th scope="col">{t('recycler.colRecord')}</th>
                <th scope="col">{t('recycler.colReceipt')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={r.lot_id}>
                  <td>{r.purchase_date}</td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <CategoryIcon slug={r.category} size={22} />
                      <span>{localName(categories.data?.find((c) => c.slug === r.category), r.category)}</span>
                      {r.is_hazardous && <span className="chip chip-red">{t('common.battery')}</span>}
                    </div>
                  </td>
                  <td>{r.ward ?? '–'}</td>
                  <td className="num">{formatKg(r.weight_kg)}</td>
                  <td className="num"><strong>{formatInr(r.price_inr)}</strong></td>
                  <td><code title={r.seller_id}>{r.seller_id.slice(0, 8)}</code></td>
                  <td>
                    <span className="stamp" title={r.lot_hash}>
                      <IconCertificate size={14} aria-hidden="true" />#{shortHash(r.lot_hash)}
                    </span>
                  </td>
                  <td>
                    <button type="button" className="btn btn-secondary" disabled={busyLot !== null}
                      onClick={() => void receipt(r.lot_id)} aria-label={`${t('recycler.receipt')} ${r.receipt_no}`}>
                      <IconFileTypePdf size={18} aria-hidden="true" />
                      {r.receipt_no}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Screen>
  );
}
