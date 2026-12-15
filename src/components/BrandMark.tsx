export const COMPANY_LOGO_URL = '/assets/aistudio/kafr_water_logo_1791054421640-DNGEgsCX_5a2009a3.jpg';

interface BrandMarkProps {
  logoUrl?: string;
  variant?: 'header' | 'login' | 'print';
  subtitle?: string;
}

export function BrandMark({
  logoUrl = COMPANY_LOGO_URL,
  variant = 'header',
  subtitle,
}: BrandMarkProps) {
  const effectiveLogo = logoUrl || COMPANY_LOGO_URL;

  if (variant === 'login') {
    return (
      <div className="flex flex-col items-center text-center gap-2.5">
        <div className="w-16 h-16 rounded-full overflow-hidden bg-white border-2 border-slate-200 p-0.5 flex items-center justify-center shadow-sm shrink-0">
          <img
            src={effectiveLogo}
            alt="شعار الشركة"
            className="w-full h-full object-cover rounded-full"
            referrerPolicy="no-referrer"
          />
        </div>
        <div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span
              dir="ltr"
              className="inline-flex items-center font-black tracking-tight text-2xl leading-none select-none"
            >
              <span className="wols-letter-w" style={{ color: '#0284c7' }}>W</span>
              <span className="wols-letter-o" style={{ color: '#059669' }}>O</span>
              <span className="wols-letter-l" style={{ color: '#1d4ed8' }}>L</span>
              <span className="wols-letter-s" style={{ color: '#d97706' }}>S</span>
            </span>
            <span className="text-slate-300 font-bold" aria-hidden="true">|</span>
            <h1 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
              نظام سجلات تشغيل محطات مياه الشرب
            </h1>
          </div>
          <p className="text-[11px] font-bold text-slate-500 mt-1">
            {subtitle || 'الشركة القابضة لمياه الشرب والصرف الصحي · منظومة التشغيل الرسمية'}
          </p>
        </div>
      </div>
    );
  }

  if (variant === 'print') {
    return (
      <div className="flex items-center gap-2.5">
        <div className="w-11 h-11 rounded-full overflow-hidden bg-white border-2 border-sky-800 p-0.5 flex items-center justify-center shrink-0">
          <img
            src={effectiveLogo}
            alt="شعار الشركة"
            className="w-full h-full object-cover rounded-full"
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="text-right">
          <p className="text-[10.5px] font-extrabold text-sky-900 leading-tight">
            {subtitle || 'الشركة القابضة لمياه الشرب والصرف الصحي'}
          </p>
          <div className="flex flex-wrap items-center gap-2 mt-0.5">
            <span
              dir="ltr"
              className="inline-flex items-center font-black tracking-tight text-lg leading-none"
            >
              <span className="wols-letter-w" style={{ color: '#0284c7' }}>W</span>
              <span className="wols-letter-o" style={{ color: '#059669' }}>O</span>
              <span className="wols-letter-l" style={{ color: '#1d4ed8' }}>L</span>
              <span className="wols-letter-s" style={{ color: '#d97706' }}>S</span>
            </span>
            <span className="text-sky-800 font-black text-xs" aria-hidden="true">|</span>
            <span className="text-[15px] font-black text-slate-950 leading-tight">
              نظام سجلات تشغيل محطات مياه الشرب
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
      <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full overflow-hidden border border-slate-300 bg-white p-0.5 shrink-0 shadow-2xs">
        <img
          src={effectiveLogo}
          alt="شعار الشركة"
          className="w-full h-full object-cover rounded-full"
          referrerPolicy="no-referrer"
        />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            dir="ltr"
            className="inline-flex items-center font-black tracking-tight text-sm sm:text-lg leading-none shrink-0 select-none"
          >
            <span className="wols-letter-w" style={{ color: '#0284c7' }}>W</span>
            <span className="wols-letter-o" style={{ color: '#059669' }}>O</span>
            <span className="wols-letter-l" style={{ color: '#1d4ed8' }}>L</span>
            <span className="wols-letter-s" style={{ color: '#d97706' }}>S</span>
          </span>
          <span className="text-slate-300 font-bold hidden sm:inline" aria-hidden="true">|</span>
          <h1 className="hidden sm:block text-sm font-extrabold text-slate-900 truncate leading-tight">
            نظام سجلات تشغيل محطات مياه الشرب
          </h1>
        </div>
        {subtitle && (
          <p className="text-[10px] text-slate-600 truncate font-bold sm:font-semibold mt-0.5 max-w-[115px] sm:max-w-none">
            <span className="sm:hidden">{subtitle.replace(/^منظومة التشغيل الرقمية\s*·\s*/, '')}</span>
            <span className="hidden sm:inline">{subtitle}</span>
          </p>
        )}
      </div>
    </div>
  );
}
