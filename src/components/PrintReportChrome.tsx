import type { ReactNode } from 'react';
import { BrandMark, COMPANY_LOGO_URL } from './BrandMark';

interface TriggerPrintParams {
  isEmbedded?: boolean;
  setErrorMessage?: (msg: string) => void;
  sectionTitle: string;
  details: string;
}

export function triggerInstitutionalPrint({
  isEmbedded = false,
  setErrorMessage,
  sectionTitle,
  details,
}: TriggerPrintParams) {
  (window as any).logUserActivity?.('print', sectionTitle, details);
  if (isEmbedded) {
    setErrorMessage?.(
      "⚠️ تنبيه: تمنع المتصفحات الطباعة المباشرة من داخل إطارات المعاينة المدمجة. يرجى الضغط على زر 'الفتح في علامة تبويب جديدة' بأعلى الصفحة لإتمام الطباعة الرسمية."
    );
    return;
  }
  window.print();
}

export interface PrintReportHeaderProps {
  docCode: string;
  title: string;
  subtitle?: string;
  stationName?: string;
  reportDate?: string;
  preparedBy?: string;
  logoUrl?: string;
  classification?: string;
}

export function PrintReportHeader({
  docCode,
  title,
  subtitle,
  stationName,
  reportDate,
  preparedBy,
  logoUrl = COMPANY_LOGO_URL,
  classification = 'وثيقة تشغيل رسمية معتمدة',
}: PrintReportHeaderProps) {
  const printTime = new Date().toLocaleString('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  const effectiveDate =
    reportDate ||
    new Date().toLocaleDateString('en-CA');

  return (
    <header className="border-t-[3px] border-t-sky-800 border-b-2 border-b-sky-900 py-2 mb-1 text-right avoid-break bg-white font-normal" dir="rtl">
      <div className="flex flex-wrap justify-between items-stretch gap-4">
        <div className="flex-1 min-w-[280px] flex flex-col justify-between gap-1.5">
          <BrandMark
            variant="print"
            logoUrl={logoUrl}
            subtitle="الشركة القابضة لمياه الشرب والصرف الصحي · الإدارة العامة للتشغيل والصيانة"
          />
          <div className="border-t border-slate-300 pt-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14.5px] font-black text-sky-950 leading-snug">{title}</h2>
              <span className="text-[8.5px] font-extrabold px-2 py-0.5 border border-sky-700 text-sky-800 bg-white">
                {classification}
              </span>
            </div>
            {subtitle && (
              <p className="text-[10px] font-semibold text-slate-600 mt-0.5 leading-snug">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="min-w-[245px] shrink-0">
          <table className="print-doc-meta-table w-full border-collapse border border-sky-900 text-[9px] tabular-nums bg-white">
            <tbody>
              <tr>
                <th className="py-1 px-2 border border-slate-300 text-right font-extrabold text-sky-900 w-24">كود الوثيقة</th>
                <td className="py-1 px-2 border border-slate-300 text-left font-mono font-black text-sky-700" dir="ltr">{docCode}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-300 text-right font-extrabold text-sky-900">المحطة / الموقع</th>
                <td className="py-1 px-2 border border-slate-300 text-right font-black text-emerald-800">{stationName || 'النظام المركزي'}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-300 text-right font-extrabold text-sky-900">تاريخ السجل</th>
                <td className="py-1 px-2 border border-slate-300 text-left font-mono font-bold text-indigo-800" dir="ltr">{effectiveDate}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-300 text-right font-extrabold text-sky-900">مُعد التقرير</th>
                <td className="py-1 px-2 border border-slate-300 text-right font-bold text-amber-800">{preparedBy || 'إدارة التشغيل'}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-300 text-right font-extrabold text-sky-900">توقيت الإصدار</th>
                <td className="py-1 px-2 border border-slate-300 text-right font-mono font-semibold text-slate-600">{printTime}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </header>
  );
}

interface PrintReportLayoutProps extends PrintReportHeaderProps {
  children: ReactNode;
}

export function PrintReportLayout({
  docCode,
  title,
  subtitle,
  stationName,
  reportDate,
  preparedBy,
  logoUrl = COMPANY_LOGO_URL,
  classification,
  children,
}: PrintReportLayoutProps) {
  const effectiveDate = reportDate || new Date().toLocaleDateString('en-CA');

  return (
    <table className="print-layout-table w-full border-collapse" dir="rtl">
      <thead className="print-layout-thead hidden print:table-header-group">
        <tr className="print-layout-row">
          <th className="print-layout-cell print-layout-header-cell font-normal text-right">
            <PrintReportHeader
              docCode={docCode}
              title={title}
              subtitle={subtitle}
              stationName={stationName}
              reportDate={reportDate}
              preparedBy={preparedBy}
              logoUrl={logoUrl}
              classification={classification}
            />
          </th>
        </tr>
      </thead>
      <tfoot className="print-layout-tfoot hidden print:table-footer-group">
        <tr className="print-layout-row">
          <td className="print-layout-cell print-layout-footer-cell">
            <div className="flex justify-between items-center text-[8px] font-bold text-slate-600 pt-1.5 border-t border-sky-800/70">
              <span>
                <span className="text-sky-900 font-black">WOLS</span> · منظومة سجلات تشغيل محطات مياه الشرب — وثيقة مؤسسية معتمدة
              </span>
              <span className="font-mono text-sky-800">
                {docCode} | {stationName || 'النظام المركزي'} | {effectiveDate}
              </span>
            </div>
          </td>
        </tr>
      </tfoot>
      <tbody className="print-layout-tbody">
        <tr className="print-layout-row">
          <td className="print-layout-cell">{children}</td>
        </tr>
      </tbody>
    </table>
  );
}

interface PrintReportSignaturesProps {
  preparedBy?: string;
  roles?: [string, string, string, string];
}

export function PrintReportSignatures({
  preparedBy,
  roles = [
    'توقيع مسؤول الوردية (المُعد)',
    'توقيع مدير المحطة',
    'مهندس التشغيل والصيانة',
    'اعتماد مدير عام التشغيل',
  ],
}: PrintReportSignaturesProps) {
  return (
    <footer className="mt-6 pt-2 avoid-break bg-white" dir="rtl">
      <div className="border border-sky-900 border-t-2 border-t-sky-700 grid grid-cols-4 print-grid-cols-4 divide-x divide-x-reverse divide-slate-300 text-center text-[9.5px] text-slate-900">
        {roles.map((role, idx) => (
          <div key={role} className="flex flex-col justify-between">
            <div className="border-b border-slate-300 py-1.5 px-2 font-black text-sky-900">
              {role}
            </div>
            <div className="h-11" />
            <div className="border-t border-dotted border-slate-300 py-1 px-2 font-bold text-[9px]">
              {idx === 0 && preparedBy ? (
                <span className="text-emerald-800 font-black">الاسم: {preparedBy}</span>
              ) : (
                <span className="text-slate-600">الاسم والتوقيع: ......................</span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-between items-center text-[8.5px] font-semibold text-slate-600 mt-1.5 pt-1 border-t border-slate-300">
        <span className="text-sky-900 font-bold">نموذج تشغيل مؤسسي معتمد — منظومة سجلات تشغيل محطات مياه الشرب (WOLS)</span>
        <span className="text-slate-600">يُحفظ بالسجل الرسمي للمحطة ويخضع للمراجعة الدورية</span>
      </div>
    </footer>
  );
}
