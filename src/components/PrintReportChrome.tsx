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
    <header className="border-t-2 border-b-2 border-slate-900 py-2.5 mb-4 text-right avoid-break bg-white" dir="rtl">
      <div className="flex flex-wrap justify-between items-stretch gap-4">
        <div className="flex-1 min-w-[280px] flex flex-col justify-between gap-2">
          <BrandMark
            variant="print"
            logoUrl={logoUrl}
            subtitle="الشركة القابضة لمياه الشرب والصرف الصحي · الإدارة العامة للتشغيل والصيانة"
          />
          <div className="border-t border-slate-300 pt-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-black text-slate-900 leading-snug">{title}</h2>
              <span className="text-[9px] font-extrabold px-2 py-0.5 border border-slate-800 text-slate-900 bg-white">
                {classification}
              </span>
            </div>
            {subtitle && (
              <p className="text-[10.5px] font-semibold text-slate-700 mt-0.5 leading-snug">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="min-w-[245px] shrink-0">
          <table className="w-full border-collapse border border-slate-800 text-[9.5px] tabular-nums bg-white">
            <tbody>
              <tr>
                <th className="py-1 px-2 border border-slate-700 text-right font-extrabold text-slate-800 w-24">كود الوثيقة</th>
                <td className="py-1 px-2 border border-slate-700 text-left font-mono font-black text-slate-900" dir="ltr">{docCode}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-700 text-right font-extrabold text-slate-800">المحطة / الموقع</th>
                <td className="py-1 px-2 border border-slate-700 text-right font-extrabold text-slate-900">{stationName || 'النظام المركزي'}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-700 text-right font-extrabold text-slate-800">تاريخ السجل</th>
                <td className="py-1 px-2 border border-slate-700 text-left font-mono font-bold text-slate-900" dir="ltr">{effectiveDate}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-700 text-right font-extrabold text-slate-800">مُعد التقرير</th>
                <td className="py-1 px-2 border border-slate-700 text-right font-bold text-slate-900">{preparedBy || 'إدارة التشغيل'}</td>
              </tr>
              <tr>
                <th className="py-1 px-2 border border-slate-700 text-right font-extrabold text-slate-800">توقيت الإصدار</th>
                <td className="py-1 px-2 border border-slate-700 text-right font-mono font-semibold text-slate-800">{printTime}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </header>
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
      <div className="border border-slate-800 grid grid-cols-4 print-grid-cols-4 divide-x divide-x-reverse divide-slate-800 text-center text-[9.5px] text-slate-900">
        {roles.map((role, idx) => (
          <div key={role} className="flex flex-col justify-between">
            <div className="border-b border-slate-400 py-1.5 px-2 font-black text-slate-900">
              {role}
            </div>
            <div className="h-11" />
            <div className="border-t border-dotted border-slate-400 py-1 px-2 font-bold text-slate-800 text-[9px]">
              {idx === 0 && preparedBy ? `الاسم: ${preparedBy}` : 'الاسم والتوقيع: ......................'}
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-between items-center text-[8.5px] font-semibold text-slate-700 mt-1.5 pt-1 border-t border-slate-300">
        <span>نموذج تشغيل مؤسسي معتمد — منظومة سجلات تشغيل محطات مياه الشرب (WOLS)</span>
        <span>يُحفظ بالسجل الرسمي للمحطة ويخضع للمراجعة الدورية</span>
      </div>
    </footer>
  );
}
