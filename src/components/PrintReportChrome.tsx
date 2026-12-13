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

interface PrintReportHeaderProps {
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
    <div className="border-b-2 border-slate-800 pb-3 mb-4 text-right avoid-break" dir="rtl">
      <div className="flex flex-wrap justify-between items-start gap-3">
        <div className="space-y-1.5">
          <BrandMark
            variant="print"
            logoUrl={logoUrl}
            subtitle="الشركة القابضة لمياه الشرب والصرف الصحي · الإدارة العامة للتشغيل والصيانة"
          />
          <div className="pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-black text-slate-900 leading-snug">{title}</h2>
              <span className="text-[9px] font-extrabold px-2 py-0.5 rounded border border-slate-400 bg-slate-100 text-slate-800">
                {classification}
              </span>
            </div>
            {subtitle && (
              <p className="text-[11px] font-semibold text-slate-600 mt-0.5">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-400 rounded-lg px-3 py-2 text-[10px] space-y-0.5 min-w-[230px] tabular-nums">
          <div className="flex justify-between gap-4 border-b border-slate-300 pb-0.5">
            <span className="font-bold text-slate-600">كود الوثيقة:</span>
            <span className="font-mono font-black text-slate-900" dir="ltr">{docCode}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="font-bold text-slate-600">المحطة / الموقع:</span>
            <span className="font-extrabold text-slate-900">{stationName || 'النظام المركزي'}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="font-bold text-slate-600">تاريخ السجل:</span>
            <span className="font-mono font-bold text-slate-900">{effectiveDate}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="font-bold text-slate-600">معد التقرير:</span>
            <span className="font-bold text-slate-900">{preparedBy || 'إدارة التشغيل'}</span>
          </div>
          <div className="flex justify-between gap-4 border-t border-slate-200 pt-0.5">
            <span className="font-bold text-slate-600">توقيت الإصدار:</span>
            <span className="font-mono font-semibold text-slate-700">{printTime}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PrintReportSignaturesProps {
  preparedBy?: string;
  roles?: [string, string, string, string];
}

export function PrintReportSignatures({
  preparedBy,
  roles = [
    'توقيع مسؤول الوردية (المعد)',
    'توقيع مدير المحطة',
    'مهندس التشغيل والصيانة',
    'اعتماد مدير عام التشغيل',
  ],
}: PrintReportSignaturesProps) {
  return (
    <div className="mt-6 pt-3 border-t-2 border-slate-400 avoid-break" dir="rtl">
      <div className="grid grid-cols-4 gap-4 print-grid-cols-4 text-center text-[10px] font-black text-slate-800">
        <div>
          <p className="mb-7">{roles[0]}:</p>
          <p className="border-b border-dashed border-slate-500 w-36 mx-auto h-4 font-bold text-slate-900">
            {preparedBy || '...........................'}
          </p>
        </div>
        <div>
          <p className="mb-7">{roles[1]}:</p>
          <p className="border-b border-dashed border-slate-500 w-36 mx-auto h-4">
            ...........................
          </p>
        </div>
        <div>
          <p className="mb-7">{roles[2]}:</p>
          <p className="border-b border-dashed border-slate-500 w-36 mx-auto h-4">
            ...........................
          </p>
        </div>
        <div>
          <p className="mb-7">{roles[3]}:</p>
          <p className="border-b border-dashed border-slate-500 w-36 mx-auto h-4">
            ...........................
          </p>
        </div>
      </div>
    </div>
  );
}
