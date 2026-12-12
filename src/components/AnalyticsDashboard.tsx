import { useState } from 'react';
import { Calculator, Droplet, Zap, Gauge, TrendingUp } from 'lucide-react';
import { Pump, PumpEvent, DailySheet, DailySheetRow } from '../types';

interface AnalyticsDashboardProps {
  pumps: Pump[];
  events: PumpEvent[];
  dailySheet: DailySheet | null;
  selectedDate: string;
  getPumpActiveMinutesInInterval: (pumpId: string, hourLabel: string) => number;
  getPumpDisplayValues: (row: DailySheetRow, pump: Pump) => { flow: string; amps: string; activeMins: number; wasRunning: boolean };
  getRowTotalFlow: (row: DailySheetRow) => string;
  getRowTotalAmps: (row: DailySheetRow) => string;
}

export function AnalyticsDashboard({
  pumps,
  dailySheet,
  getPumpDisplayValues,
  getRowTotalFlow,
  getRowTotalAmps
}: AnalyticsDashboardProps) {
  const [calcFlow, setCalcFlow] = useState<string>('50');
  const [calcHours, setCalcHours] = useState<string>('12');
  const [calcVolts, setCalcVolts] = useState<string>('380');
  const [calcAmps1, setCalcAmps1] = useState<string>('80');
  const [calcAmps2, setCalcAmps2] = useState<string>('80');
  const [calcAmps3, setCalcAmps3] = useState<string>('80');

  const calculateDailyWaterVolume = () => {
    if (!dailySheet) return 0;
    let totalM3 = 0;
    dailySheet.rows.forEach(row => {
      const totalFlowLps = parseFloat(getRowTotalFlow(row));
      if (!isNaN(totalFlowLps)) {
        totalM3 += totalFlowLps * 3.6;
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };

  const calculateAverageVoltage = () => {
    if (!dailySheet) return 0;
    let sum = 0;
    let count = 0;
    dailySheet.rows.forEach(row => {
      if (row.voltage !== '' && row.voltage !== undefined) {
        const val = parseFloat(row.voltage);
        if (!isNaN(val) && val > 0) {
          sum += val;
          count++;
        }
      }
    });
    return count > 0 ? Math.round(sum / count) : 0;
  };

  const calculateAverageAmps = () => {
    if (!dailySheet) return { p1: 0, p2: 0, p3: 0 };
    let sum = 0;
    let count = 0;
    dailySheet.rows.forEach(row => {
      const totalAmpsStr = getRowTotalAmps(row);
      const val = parseFloat(totalAmpsStr);
      if (!isNaN(val) && val > 0) {
        sum += val;
        count++;
      }
    });
    const avgVal = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
    return { p1: avgVal, p2: avgVal, p3: avgVal };
  };

  const calculatePumpDailyVolume = (pumpId: string) => {
    if (!dailySheet) return 0;
    let totalM3 = 0;
    const pump = pumps.find(p => p.id === pumpId);
    if (!pump) return 0;
    dailySheet.rows.forEach(row => {
      const pDisp = getPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) {
          totalM3 += val * 3.6;
        }
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };

  const totalDailyVol = calculateDailyWaterVolume();
  const avgVolts = calculateAverageVoltage();
  const { p1, p2, p3 } = calculateAverageAmps();
  const overallAvgAmps = (p1 + p2 + p3) / 3;
  const hasAmps = p1 > 0 || p2 > 0 || p3 > 0;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print" dir="rtl" id="analyticsDashboard">
      <div className="border-b border-slate-100 pb-2.5 mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
            <Calculator className="w-4 h-4 text-sky-700" />
            مؤشرات كميات المياه والطاقة اليومية
          </h2>
          <p className="text-slate-500 text-[11px] mt-0.5">
            رصد تحليلي لكمية التدفق اليومي بالمتر المكعب ومتوسطات الجهد والتيار الكهربائي لمخطط الـ ٢٤ ساعة
          </p>
        </div>
      </div>

      {/* 3-Card KPI Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3.5">
        {/* Card 1: Water Production Quantity */}
        <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-[3px] border-t-sky-600 rounded-xl p-3 flex flex-col justify-between shadow-2xs">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-slate-700 text-[11px] font-bold flex items-center gap-1.5">
                <span className="p-1 bg-sky-100 text-sky-700 rounded-md">
                  <Droplet className="w-3.5 h-3.5" />
                </span>
                إجمالي كمية المياه اليومية
              </span>
              <span className="text-[10px] bg-sky-100 text-sky-800 border border-sky-200 px-1.5 py-0.5 rounded font-bold">م³ / يوم</span>
            </div>

            <div className="text-xl font-black text-sky-800 tracking-tight tabular-nums select-all">
              {totalDailyVol.toLocaleString('ar-EG')} <span className="text-xs text-slate-700 font-bold">متر مكعب</span>
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-sky-100 text-[10px] text-slate-600 leading-relaxed">
            <div className="flex justify-between items-center">
              <span>المعادلة:</span>
              <span className="font-mono text-sky-800 font-bold">لتر/ث × ٣.٦ = م³/س</span>
            </div>
          </div>
        </div>

        {/* Card 2: Average Voltage */}
        <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-[3px] border-t-emerald-600 rounded-xl p-3 flex flex-col justify-between shadow-2xs">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-slate-700 text-[11px] font-bold flex items-center gap-1.5">
                <span className="p-1 bg-emerald-100 text-emerald-700 rounded-md">
                  <Zap className="w-3.5 h-3.5" />
                </span>
                متوسط جهد الشبكة (الفولت)
              </span>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded font-bold">فولت</span>
            </div>

            <div className="text-xl font-black text-emerald-800 tracking-tight tabular-nums">
              {avgVolts > 0 ? `${avgVolts.toLocaleString('ar-EG')} فولت` : 'غير مسجل'}
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-emerald-100 text-[10px] text-slate-600">
            <div className="w-full bg-emerald-100 rounded-full h-1.5 mb-1.5 overflow-hidden">
              <div
                className="bg-emerald-600 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, (avgVolts / 440) * 100)}%` }}
              />
            </div>
            <div className="flex justify-between">
              <span>الجهد المقنن:</span>
              <span className="font-bold text-slate-700">٣٨٠ ~ ٤٠٠ فولت</span>
            </div>
          </div>
        </div>

        {/* Card 3: 3-Phase Amperage */}
        <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-[3px] border-t-amber-500 rounded-xl p-3 flex flex-col justify-between shadow-2xs">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-slate-700 text-[11px] font-bold flex items-center gap-1.5">
                <span className="p-1 bg-amber-100 text-amber-700 rounded-md">
                  <Gauge className="w-3.5 h-3.5" />
                </span>
                متوسط أمبير اللوحة الكهربائية
              </span>
              <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded font-bold">أمبير</span>
            </div>

            <div className="text-xl font-black text-amber-800 tracking-tight tabular-nums mb-2">
              {hasAmps ? `${Math.round(overallAvgAmps).toLocaleString('ar-EG')} أمبير` : '٠ أمبير'}
              <span className="text-[10px] text-slate-500 font-bold mr-1.5">(متوسط عام)</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: 'وجه ١', val: p1 },
                { label: 'وجه ٢', val: p2 },
                { label: 'وجه ٣', val: p3 }
              ].map((phase, idx) => (
                <div key={idx} className="text-center bg-white border border-amber-200/80 rounded-lg py-1 px-1.5">
                  <div className="text-[9px] text-slate-500 font-bold">{phase.label}</div>
                  <div className="text-xs font-extrabold text-amber-800 tabular-nums">
                    {phase.val > 0 ? `${phase.val.toLocaleString('ar-EG')} أ` : '-'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-amber-100 flex justify-between text-[10px] text-slate-600">
            <span>اتزان الأحمال:</span>
            {hasAmps ? (() => {
              const maxAmp = Math.max(p1, p2, p3);
              const minAmp = Math.min(p1, p2, p3);
              const unbalance = maxAmp > 0 ? ((maxAmp - minAmp) / maxAmp) * 100 : 0;
              return unbalance < 10
                ? <span className="text-emerald-700 font-bold">متزن</span>
                : unbalance < 20
                  ? <span className="text-amber-700 font-bold">تفاوت بسيط</span>
                  : <span className="text-red-700 font-bold">تفاوت كبير</span>;
            })() : <span className="text-slate-400">بانتظار القراءات</span>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* Section A: Individual Pump Water Contribution */}
        <div className="lg:col-span-7 bg-slate-50/80 border border-slate-200 rounded-xl p-3">
          <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 mb-2.5 border-b border-slate-200 pb-2">
            <TrendingUp className="w-3.5 h-3.5 text-sky-700" />
            توزيع إسهام وإنتاجية كل طلمبة على حدة (م³ / يوم)
          </h3>

          {pumps.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">لا توجد طلمبات مضافة لحساب إنتاجيتها.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {pumps.map((pump) => {
                const pVol = calculatePumpDailyVolume(pump.id);
                const pct = totalDailyVol > 0 ? Math.round((pVol / totalDailyVol) * 100) : 0;

                return (
                  <div key={pump.id} className="bg-white border border-slate-200 hover:border-sky-300 transition-colors rounded-lg p-2.5 shadow-2xs">
                    <div className="flex justify-between items-center mb-1 text-[11px] font-bold">
                      <span className="text-slate-900 truncate">{pump.name}</span>
                      <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                        <span className="text-sky-800 font-extrabold">{pVol.toLocaleString('ar-EG')} م³</span>
                        <span className="text-sky-800 bg-sky-50 border border-sky-200 px-1 py-0.2 rounded text-[10px]">({pct.toLocaleString('ar-EG')}%)</span>
                      </div>
                    </div>

                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-sky-600 h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex justify-between text-[10px] text-slate-500 mt-1 tabular-nums">
                      <span>التصرف: {pump.discharge || 0} ل/ث</span>
                      <span>الضغط: {pump.pressure || 0} بار</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Section B: Scenario Calculator Tool */}
        <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-3">
          <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 mb-2.5 border-b border-slate-200 pb-2">
            <Calculator className="w-3.5 h-3.5 text-amber-600" />
            الحاسبة التقديرية للتصرف والقدرة
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {/* Part 1: Water Vol calculator */}
            <div className="bg-white border border-slate-200 rounded-lg p-2.5 flex flex-col justify-between">
              <div>
                <h4 className="text-[11px] font-bold text-sky-800 mb-2">تقدير كمية المياه المنتجة</h4>
                <div className="grid grid-cols-2 gap-1.5 mb-2">
                  <div>
                    <label className="block text-[9px] text-slate-500 mb-0.5 font-bold">التصرف (ل/ث):</label>
                    <input
                      type="number"
                      value={calcFlow}
                      onChange={(e) => setCalcFlow(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 rounded py-1 px-1.5 text-center font-bold text-[11px] tabular-nums outline-none focus:border-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-slate-500 mb-0.5 font-bold">الساعات:</label>
                    <input
                      type="number"
                      max="24"
                      value={calcHours}
                      onChange={(e) => setCalcHours(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 rounded py-1 px-1.5 text-center font-bold text-[11px] tabular-nums outline-none focus:border-sky-600"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-sky-50 border border-sky-200 rounded-md p-1.5 text-center">
                <div className="text-[9px] text-slate-600 font-bold">حجم المياه الناتج:</div>
                <div className="text-sm font-black text-sky-800 tabular-nums">
                  {(() => {
                    const f = parseFloat(calcFlow) || 0;
                    const h = parseFloat(calcHours) || 0;
                    return Math.round(f * 3.6 * h).toLocaleString('ar-EG');
                  })()} <span className="text-[10px] text-slate-700 font-bold">م³</span>
                </div>
              </div>
            </div>

            {/* Part 2: Electrical Power calculator */}
            <div className="bg-white border border-slate-200 rounded-lg p-2.5 flex flex-col justify-between">
              <div>
                <h4 className="text-[11px] font-bold text-amber-800 mb-2">تقدير القدرة الكهربائية</h4>
                <div className="space-y-1.5 mb-2">
                  <div>
                    <label className="block text-[9px] text-slate-500 mb-0.5 font-bold">متوسط الجهد (فولت):</label>
                    <input
                      type="number"
                      value={calcVolts}
                      onChange={(e) => setCalcVolts(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 rounded py-1 px-1.5 text-center font-bold text-[11px] tabular-nums outline-none focus:border-amber-600"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    <div>
                      <label className="block text-[9px] text-slate-500 mb-0.5 font-bold text-center">أ١</label>
                      <input
                        type="number"
                        value={calcAmps1}
                        onChange={(e) => setCalcAmps1(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 text-slate-900 rounded py-1 text-center font-bold text-[11px] tabular-nums outline-none focus:border-amber-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] text-slate-500 mb-0.5 font-bold text-center">أ٢</label>
                      <input
                        type="number"
                        value={calcAmps2}
                        onChange={(e) => setCalcAmps2(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 text-slate-900 rounded py-1 text-center font-bold text-[11px] tabular-nums outline-none focus:border-amber-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] text-slate-500 mb-0.5 font-bold text-center">أ٣</label>
                      <input
                        type="number"
                        value={calcAmps3}
                        onChange={(e) => setCalcAmps3(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 text-slate-900 rounded py-1 text-center font-bold text-[11px] tabular-nums outline-none focus:border-amber-600"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-md p-1.5 text-center">
                <div className="text-[9px] text-slate-600 font-bold">القدرة الظاهرية:</div>
                <div className="text-sm font-black text-amber-800 tabular-nums">
                  {(() => {
                    const v = parseFloat(calcVolts) || 0;
                    const a1 = parseFloat(calcAmps1) || 0;
                    const a2 = parseFloat(calcAmps2) || 0;
                    const a3 = parseFloat(calcAmps3) || 0;
                    const avgAmps = (a1 + a2 + a3) / 3;
                    const kva = (Math.sqrt(3) * v * avgAmps) / 1000;
                    return kva.toFixed(1).replace(/\.0$/, '');
                  })()} <span className="text-[10px] text-slate-700 font-bold">kVA</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
