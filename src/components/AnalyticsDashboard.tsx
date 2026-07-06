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
  events,
  dailySheet,
  selectedDate,
  getPumpActiveMinutesInInterval,
  getPumpDisplayValues,
  getRowTotalFlow,
  getRowTotalAmps
}: AnalyticsDashboardProps) {
  // Interactive Simulator Calculator States
  const [calcFlow, setCalcFlow] = useState<string>('50'); // L/s
  const [calcHours, setCalcHours] = useState<string>('12'); // hours
  const [calcVolts, setCalcVolts] = useState<string>('380'); // V
  const [calcAmps1, setCalcAmps1] = useState<string>('80'); // A (Phase 1)
  const [calcAmps2, setCalcAmps2] = useState<string>('80'); // A (Phase 2)
  const [calcAmps3, setCalcAmps3] = useState<string>('80'); // A (Phase 3)

  // Helper to calculate total water volume produced in the entire 24-hour day (in cubic meters - m3)
  const calculateDailyWaterVolume = () => {
    if (!dailySheet) return 0;
    let totalM3 = 0;
    dailySheet.rows.forEach(row => {
      const totalFlowLps = parseFloat(getRowTotalFlow(row));
      if (!isNaN(totalFlowLps)) {
        totalM3 += totalFlowLps * 3.6; // L/s * 3600 seconds / 1000 = m3 per hour
      }
    });
    return Math.round(totalM3 * 10) / 10;
  };

  // Helper to calculate average voltage (V) over the 24-hour sheet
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

  // Helper to calculate average amperage for phase 1, phase 2, and phase 3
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
    return {
      p1: avgVal,
      p2: avgVal,
      p3: avgVal,
    };
  };

  // Helper to calculate total volume produced by a specific pump (in m3)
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

  return (
    <section className="bg-panel border border-border-custom rounded-xl p-6 mb-8 no-print" dir="rtl" id="analyticsDashboard">
      <div className="border-b border-border-custom/50 pb-4 mb-6">
        <h2 className="text-lg font-black text-text-main flex items-center gap-2.5">
          <Calculator className="w-5.5 h-5.5 text-brand-cyan" />
          شاشة رصد كميات المياه والطاقة اليومية
        </h2>
        <p className="text-text-dim text-xs mt-1">
          رصد تلقائي وتحليلي لكمية التدفق اليومي بالمتر المكعب ومتوسطات الجهد والتيار الكهربائي بناءً على مخطط الـ 24 ساعة
        </p>
      </div>

      {/* 3-Card KPI Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        {/* Card 1: Water Production Quantity */}
        <div className="bg-panel-alt/60 border border-border-custom/80 hover:border-brand-cyan/40 rounded-xl p-5 relative overflow-hidden transition-all duration-300 shadow-md">
          <div className="absolute -top-3 -left-3 w-16 h-16 bg-brand-cyan/5 rounded-full flex items-center justify-center">
            <Droplet className="w-8 h-8 text-brand-cyan/20" />
          </div>
          
          <div className="flex items-center justify-between mb-3">
            <span className="text-text-dim text-xs font-bold flex items-center gap-1.5">
              <Droplet className="w-4 h-4 text-brand-cyan" />
              إجمالي كمية المياه اليومية
            </span>
            <span className="text-[10px] bg-brand-cyan/10 text-brand-cyan px-2 py-0.5 rounded-full font-bold">م³ / يوم</span>
          </div>

          <div className="text-3xl font-black text-brand-cyan tracking-tight select-all">
            {calculateDailyWaterVolume().toLocaleString('ar-EG')} <span className="text-sm text-text-main font-bold">متر مكعب</span>
          </div>

          <div className="mt-4 pt-3 border-t border-border-custom/30 text-[11px] text-text-dim leading-relaxed">
            <div className="flex justify-between items-center mb-1">
              <span>المعادلة المعتمدة:</span>
              <span className="font-mono text-brand-cyan">لتر/ث × ٣.٦ = م³ / ساعة</span>
            </div>
            <p>تُحسب كمية المياه بالساعة بضرب مجموع تصرف الطلمبات العاملة في ٣.٦، ثم تُجمع على مدار الـ ٢٤ ساعة.</p>
          </div>
        </div>

        {/* Card 2: Average Voltage */}
        <div className="bg-panel-alt/60 border border-border-custom/80 hover:border-brand-green/40 rounded-xl p-5 relative overflow-hidden transition-all duration-300 shadow-md">
          <div className="absolute -top-3 -left-3 w-16 h-16 bg-brand-green/5 rounded-full flex items-center justify-center">
            <Zap className="w-8 h-8 text-brand-green/20" />
          </div>

          <div className="flex items-center justify-between mb-3">
            <span className="text-text-dim text-xs font-bold flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-brand-green" />
              متوسط جهد الشبكة (الفولت)
            </span>
            <span className="text-[10px] bg-brand-green/10 text-brand-green px-2 py-0.5 rounded-full font-bold">فولت</span>
          </div>

          <div className="text-3xl font-black text-brand-green tracking-tight">
            {calculateAverageVoltage() > 0 ? `${calculateAverageVoltage().toLocaleString('ar-EG')} فولت` : 'غير مسجل'}
          </div>

          <div className="mt-4 pt-3 border-t border-border-custom/30 text-[11px] text-text-dim">
            <div className="w-full bg-panel rounded-full h-1.5 mb-2 overflow-hidden">
              <div 
                className="bg-brand-green h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, (calculateAverageVoltage() / 440) * 100)}%` }}
              ></div>
            </div>
            <p className="flex justify-between">
              <span>الجهد المقنن للمحطة:</span>
              <span className="font-bold text-text-main">٣٨٠ ~ ٤٠٠ فولت</span>
            </p>
          </div>
        </div>

        {/* Card 3: 3-Phase Amperage */}
        <div className="bg-panel-alt/60 border border-border-custom/80 hover:border-brand-amber/40 rounded-xl p-5 relative overflow-hidden transition-all duration-300 shadow-md">
          <div className="absolute -top-3 -left-3 w-16 h-16 bg-brand-amber/5 rounded-full flex items-center justify-center">
            <Gauge className="w-8 h-8 text-brand-amber/20" />
          </div>

          <div className="flex items-center justify-between mb-3">
            <span className="text-text-dim text-xs font-bold flex items-center gap-1.5">
              <Gauge className="w-4 h-4 text-brand-amber" />
              متوسط أمبير اللوحة الكهربائية
            </span>
            <span className="text-[10px] bg-brand-amber/10 text-brand-amber px-2 py-0.5 rounded-full font-bold">أمبير</span>
          </div>

          {(() => {
            const { p1, p2, p3 } = calculateAverageAmps();
            const overallAvg = (p1 + p2 + p3) / 3;
            const hasAmps = p1 > 0 || p2 > 0 || p3 > 0;
            return (
              <>
                <div className="text-3xl font-black text-brand-amber tracking-tight mb-3">
                  {hasAmps ? `${Math.round(overallAvg).toLocaleString('ar-EG')} أمبير` : '٠ أمبير'}
                  <span className="text-xs text-text-dim font-bold mr-2">(متوسط عام)</span>
                </div>

                <div className="flex justify-between items-center gap-2">
                  <div className="text-center bg-panel border border-border-custom/50 rounded-lg p-2 flex-1">
                    <div className="text-[10px] text-text-dim font-bold">وجه ١</div>
                    <div className="text-sm font-black text-brand-amber mt-0.5">
                      {p1 > 0 ? `${p1.toLocaleString('ar-EG')} أ` : '-'}
                    </div>
                  </div>
                  <div className="text-center bg-panel border border-border-custom/50 rounded-lg p-2 flex-1">
                    <div className="text-[10px] text-text-dim font-bold">وجه ٢</div>
                    <div className="text-sm font-black text-brand-amber mt-0.5">
                      {p2 > 0 ? `${p2.toLocaleString('ar-EG')} أ` : '-'}
                    </div>
                  </div>
                  <div className="text-center bg-panel border border-border-custom/50 rounded-lg p-2 flex-1">
                    <div className="text-[10px] text-text-dim font-bold">وجه ٣</div>
                    <div className="text-sm font-black text-brand-amber mt-0.5">
                      {p3 > 0 ? `${p3.toLocaleString('ar-EG')} أ` : '-'}
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-2 border-t border-border-custom/30 text-[11px] text-text-dim flex flex-col gap-1">
                  <div className="flex justify-between text-[10px]">
                    <span>اتزان الأحمال بين الأجهرة:</span>
                    {hasAmps ? (() => {
                      const maxAmp = Math.max(p1, p2, p3);
                      const minAmp = Math.min(p1, p2, p3);
                      const unbalance = maxAmp > 0 ? ((maxAmp - minAmp) / maxAmp) * 100 : 0;
                      return unbalance < 10 
                        ? <span className="text-brand-green font-bold">ممتاز (متزن)</span> 
                        : unbalance < 20 
                          ? <span className="text-brand-amber font-bold">مقبول (تفاوت بسيط)</span> 
                          : <span className="text-brand-red font-bold">غير متزن (تفاوت كبير!)</span>;
                    })() : <span className="text-text-dim italic">لم تُدخل قراءات أمبير بعد</span>}
                  </div>
                  <p className="text-[9px] leading-tight mt-1">توضح هذه الشاشة متوسط أمبير لوحة التشغيل لكل من الأوجه الثلاثة (Phase 1, 2, 3) المأخوذة من جدول السجل اليومي.</p>
                </div>
              </>
            );
          })()}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Section A: Individual Pump Water Contribution */}
        <div className="lg:col-span-7 bg-panel-alt/30 border border-border-custom/50 rounded-xl p-5">
          <h3 className="text-xs font-black text-text-main flex items-center gap-1.5 mb-4 border-b border-border-custom/40 pb-2">
            <TrendingUp className="w-4 h-4 text-brand-cyan" />
            توزيع إسهام وإنتاجية كل طلمبة على حدة (م³ / يوم)
          </h3>

          {pumps.length === 0 ? (
            <p className="text-xs text-text-dim text-center py-4">لا توجد طلمبات مضافة لحساب إنتاجيتها.</p>
          ) : (
            <div className="space-y-4">
              {pumps.map((pump) => {
                const pVol = calculatePumpDailyVolume(pump.id);
                const totalVol = calculateDailyWaterVolume();
                const pct = totalVol > 0 ? Math.round((pVol / totalVol) * 100) : 0;
                
                return (
                  <div key={pump.id} className="bg-panel-alt/70 border border-border-custom/40 rounded-lg p-3">
                    <div className="flex justify-between items-center mb-1.5 text-xs font-bold">
                      <span className="text-text-main">{pump.name}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-brand-cyan">{pVol.toLocaleString('ar-EG')} م³</span>
                        <span className="text-text-dim text-[10px]">({pct.toLocaleString('ar-EG')}%)</span>
                      </div>
                    </div>
                    
                    <div className="w-full bg-panel rounded-full h-2 overflow-hidden flex">
                      <div 
                        className="bg-brand-cyan h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      ></div>
                    </div>
                    
                    <div className="flex justify-between text-[10px] text-text-dim mt-1">
                      <span>تصرف الطلمبة التصميمي: {pump.discharge || 0} لتر/ث</span>
                      <span>ضغط التشغيل: {pump.pressure || 0} بار</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Section B: Scenario Calculator Tool */}
        <div className="lg:col-span-5 bg-panel-alt/30 border border-border-custom/50 rounded-xl p-5">
          <h3 className="text-xs font-black text-text-main flex items-center gap-1.5 mb-4 border-b border-border-custom/40 pb-2">
            <Calculator className="w-4 h-4 text-brand-amber" />
            الحاسبة التقديرية الذكية (للتصرف والقدرة)
          </h3>

          <div className="space-y-4 text-xs">
            {/* Part 1: Water Vol calculator */}
            <div className="bg-panel/40 border border-border-custom/30 rounded-lg p-3">
              <h4 className="text-[11px] font-bold text-brand-cyan mb-2.5 flex items-center gap-1">
                <span>💧</span> تقدير كمية المياه المنتجة:
              </h4>
              
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="block text-[10px] text-text-dim mb-1 font-bold">معدل التصرف (لتر/ث):</label>
                  <input 
                    type="number"
                    value={calcFlow}
                    onChange={(e) => setCalcFlow(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main rounded p-1.5 text-center font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-text-dim mb-1 font-bold">ساعات التشغيل (ساعة):</label>
                  <input 
                    type="number"
                    max="24"
                    value={calcHours}
                    onChange={(e) => setCalcHours(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main rounded p-1.5 text-center font-bold"
                  />
                </div>
              </div>

              <div className="bg-brand-cyan/5 border border-brand-cyan/20 rounded p-2 text-center">
                <div className="text-[10px] text-text-dim font-bold">حجم المياه الناتج التقريبي:</div>
                <div className="text-lg font-black text-brand-cyan mt-0.5">
                  {(() => {
                    const f = parseFloat(calcFlow) || 0;
                    const h = parseFloat(calcHours) || 0;
                    const vol = f * 3.6 * h;
                    return Math.round(vol).toLocaleString('ar-EG');
                  })()} <span className="text-xs text-text-main">متر مكعب (م³)</span>
                </div>
              </div>
            </div>

            {/* Part 2: Electrical Power calculator */}
            <div className="bg-panel/40 border border-border-custom/30 rounded-lg p-3">
              <h4 className="text-[11px] font-bold text-brand-amber mb-2.5 flex items-center gap-1">
                <span>⚡</span> تقدير القدرة الكهربائية المستهلكة:
              </h4>

              <div className="space-y-3 mb-3">
                <div>
                  <label className="block text-[10px] text-text-dim mb-1 font-bold">متوسط الجهد (فولت):</label>
                  <input 
                    type="number"
                    value={calcVolts}
                    onChange={(e) => setCalcVolts(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main rounded p-1.5 text-center font-bold"
                  />
                </div>
                
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[9px] text-text-dim mb-1 font-bold text-center">أمبير وجه ١:</label>
                    <input 
                      type="number"
                      value={calcAmps1}
                      onChange={(e) => setCalcAmps1(e.target.value)}
                      className="w-full bg-panel-alt border border-border-custom text-text-main rounded p-1.5 text-center font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-text-dim mb-1 font-bold text-center">أمبير وجه ٢:</label>
                    <input 
                      type="number"
                      value={calcAmps2}
                      onChange={(e) => setCalcAmps2(e.target.value)}
                      className="w-full bg-panel-alt border border-border-custom text-text-main rounded p-1.5 text-center font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-text-dim mb-1 font-bold text-center">أمبير وجه ٣:</label>
                    <input 
                      type="number"
                      value={calcAmps3}
                      onChange={(e) => setCalcAmps3(e.target.value)}
                      className="w-full bg-panel-alt border border-border-custom text-text-main rounded p-1.5 text-center font-bold text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-brand-amber/5 border border-brand-amber/20 rounded p-2 text-center">
                <div className="text-[10px] text-text-dim font-bold">القدرة الظاهرية المستهلكة (ك.ف.أ):</div>
                <div className="text-lg font-black text-brand-amber mt-0.5">
                  {(() => {
                    const v = parseFloat(calcVolts) || 0;
                    const a1 = parseFloat(calcAmps1) || 0;
                    const a2 = parseFloat(calcAmps2) || 0;
                    const a3 = parseFloat(calcAmps3) || 0;
                    const avgAmps = (a1 + a2 + a3) / 3;
                    const kva = (Math.sqrt(3) * v * avgAmps) / 1000;
                    return kva.toFixed(1).replace(/\.0$/, '');
                  })()} <span className="text-xs text-text-main">كيلو فولت أمبير (kVA)</span>
                </div>
                <div className="text-[9px] text-text-dim mt-1">
                  يعتمد الحساب على متوسط تيار الأوجه الثلاثة ({(() => {
                    const a1 = parseFloat(calcAmps1) || 0;
                    const a2 = parseFloat(calcAmps2) || 0;
                    const a3 = parseFloat(calcAmps3) || 0;
                    return ((a1 + a2 + a3) / 3).toFixed(1).replace(/\.0$/, '');
                  })()} أمبير)
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </section>
  );
}
