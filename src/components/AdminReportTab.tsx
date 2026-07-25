import React, { useState, useEffect } from 'react';
import { 
  Building2, 
  Droplet, 
  Zap, 
  Gauge, 
  Printer, 
  FileSpreadsheet, 
  Activity, 
  TrendingUp, 
  Calendar,
  Layers,
  Settings,
  User,
  Clock,
  ShieldAlert,
  Info,
  ChevronDown,
  Sparkles,
  FlaskConical,
  TestTube,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { 
  collection, 
  getDocs, 
  getDoc, 
  doc 
} from 'firebase/firestore';
import { db } from '../firebase';
import { Station, AppUser, Pump, TreatmentUnit } from '../types';

interface StationDetail {
  station: Station;
  pumps: Pump[];
  treatmentUnits: TreatmentUnit[];
  dailySheet: any;
  filteredDailySheet: any;
  washDailySheet: any;
  boosterDailySheet: any;
  rawWaterM3: number;
  filteredWaterM3: number;
  washWaterM3: number;
  boosterWaterM3: number;
  avgVoltage: number;
  runningPumpsCount: number;
  activeFiltersCount: number;
  recentLogsCount: number;
  totalChlorineCylinders: number;
  activeChlorineCylinders: number;
  leakingChlorineCylinders: number;
  activeAlumPumpsCount: number;
  totalAlumSolutionVolume: number;
}

interface AdminReportTabProps {
  stations: Station[];
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  currentUser: AppUser;
  setErrorMessage: (msg: string) => void;
}

export function AdminReportTab({
  stations,
  selectedDate,
  setSelectedDate,
  currentUser,
  setErrorMessage
}: AdminReportTabProps) {
  const [stationDetails, setStationDetails] = useState<StationDetail[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeStationId, setActiveStationId] = useState<string>('all');
  const [successMessage, setSuccessMessage] = useState<string>('');

  useEffect(() => {
    let active = true;

    async function loadAllStationDetails() {
      setLoading(true);
      try {
        const details: StationDetail[] = [];

        for (const station of stations) {
          // 1. Fetch Pumps
          const pumpsRef = collection(db, 'stations', station.id, 'pumps');
          const pumpsSnap = await getDocs(pumpsRef);
          const pumps: Pump[] = [];
          pumpsSnap.forEach(d => {
            pumps.push({ id: d.id, ...d.data() } as Pump);
          });

          // 2. Fetch Treatment Units
          const unitsRef = collection(db, 'stations', station.id, 'treatmentUnits');
          const unitsSnap = await getDocs(unitsRef);
          const treatmentUnits: TreatmentUnit[] = [];
          unitsSnap.forEach(d => {
            treatmentUnits.push({ id: d.id, ...d.data() } as TreatmentUnit);
          });

          // 3. Fetch Daily Sheets
          const dailySheetRef = doc(db, 'stations', station.id, 'daily_sheets', selectedDate);
          const dailySheetSnap = await getDoc(dailySheetRef);
          const dailySheet = dailySheetSnap.exists() ? dailySheetSnap.data() : null;

          // 4. Fetch Filtered Daily Sheets
          const filteredDailySheetRef = doc(db, 'stations', station.id, 'filtered_daily_sheets', selectedDate);
          const filteredDailySheetSnap = await getDoc(filteredDailySheetRef);
          const filteredDailySheet = filteredDailySheetSnap.exists() ? filteredDailySheetSnap.data() : null;

          // 5. Fetch Wash Daily Sheets
          const washDailySheetRef = doc(db, 'stations', station.id, 'wash_daily_sheets', selectedDate);
          const washDailySheetSnap = await getDoc(washDailySheetRef);
          const washDailySheet = washDailySheetSnap.exists() ? washDailySheetSnap.data() : null;

          // 6. Fetch Booster Daily Sheets
          const boosterDailySheetRef = doc(db, 'stations', station.id, 'booster_daily_sheets', selectedDate);
          const boosterDailySheetSnap = await getDoc(boosterDailySheetRef);
          const boosterDailySheet = boosterDailySheetSnap.exists() ? boosterDailySheetSnap.data() : null;

          // 7. Recent logs count
          const logsRef = collection(db, 'stations', station.id, 'activityLogs');
          const logsSnap = await getDocs(logsRef);
          const logsCount = logsSnap.size;

          // 8. Fetch Chlorine Cylinders
          const chlorineRef = collection(db, 'stations', station.id, 'chlorineCylinders');
          const chlorineSnap = await getDocs(chlorineRef);
          let totalChlorineCylinders = chlorineSnap.size;
          let activeChlorineCylinders = 0;
          let leakingChlorineCylinders = 0;
          chlorineSnap.forEach(d => {
            const cData = d.data();
            if (cData.status === 'in_use' || cData.status === 'full') activeChlorineCylinders++;
            if (cData.hasLeak) leakingChlorineCylinders++;
          });

          // 9. Fetch Alum Dosing & Lifting Pumps
          const alumDosingSnap = await getDocs(collection(db, 'stations', station.id, 'alumDosingPumps'));
          const alumLiftingSnap = await getDocs(collection(db, 'stations', station.id, 'alumLiftingPumps'));
          let activeAlumPumpsCount = 0;
          alumDosingSnap.forEach(d => { if (d.data().status === 'running') activeAlumPumpsCount++; });
          alumLiftingSnap.forEach(d => { if (d.data().status === 'running') activeAlumPumpsCount++; });

          // 10. Fetch Alum Solution Tanks
          const alumTanksSnap = await getDocs(collection(db, 'stations', station.id, 'alumSolutionTanks'));
          let totalAlumSolutionVolume = 0;
          alumTanksSnap.forEach(d => {
            const vol = parseFloat(d.data().currentVolume || '0');
            if (!isNaN(vol)) totalAlumSolutionVolume += vol;
          });

          // --- Computations ---
          // A. Raw Water Produced
          let rawWaterM3 = 0;
          if (dailySheet && dailySheet.rows) {
            let totalLps = 0;
            dailySheet.rows.forEach((row: any) => {
              let rowTotalLps = 0;
              if (row.pumpsData) {
                Object.values(row.pumpsData).forEach((pData: any) => {
                  if (pData && pData.flow) {
                    const val = parseFloat(pData.flow);
                    if (!isNaN(val)) rowTotalLps += val;
                  }
                });
              } else {
                const tf = parseFloat(row.totalFlow);
                if (!isNaN(tf) && tf > 0) {
                  rowTotalLps = tf;
                } else {
                  ['pump1Flow', 'pump2Flow', 'pump3Flow'].forEach((key) => {
                    const val = parseFloat(row[key]);
                    if (!isNaN(val)) rowTotalLps += val;
                  });
                }
              }
              totalLps += rowTotalLps;
            });
            rawWaterM3 = Math.round(totalLps * 3.6 * 10) / 10;
          }

          // B. Filtered Water Produced
          let filteredWaterM3 = 0;
          if (filteredDailySheet && filteredDailySheet.rows) {
            let totalLps = 0;
            filteredDailySheet.rows.forEach((row: any) => {
              let rowTotalLps = 0;
              if (row.pumpsData) {
                Object.values(row.pumpsData).forEach((pData: any) => {
                  if (pData && pData.flow) {
                    const val = parseFloat(pData.flow);
                    if (!isNaN(val)) rowTotalLps += val;
                  }
                });
              } else {
                const tf = parseFloat(row.totalFlow);
                if (!isNaN(tf)) rowTotalLps = tf;
              }
              totalLps += rowTotalLps;
            });
            filteredWaterM3 = Math.round(totalLps * 3.6 * 10) / 10;
          }

          // C. Wash Water Produced
          let washWaterM3 = 0;
          if (washDailySheet && washDailySheet.rows) {
            let totalLps = 0;
            washDailySheet.rows.forEach((row: any) => {
              let rowTotalLps = 0;
              if (row.pumpsData) {
                Object.values(row.pumpsData).forEach((pData: any) => {
                  if (pData && pData.flow) {
                    const val = parseFloat(pData.flow);
                    if (!isNaN(val)) rowTotalLps += val;
                  }
                });
              } else {
                const tf = parseFloat(row.totalFlow);
                if (!isNaN(tf)) rowTotalLps = tf;
              }
              totalLps += rowTotalLps;
            });
            washWaterM3 = Math.round(totalLps * 3.6 * 10) / 10;
          }

          // D. Booster Water Produced
          let boosterWaterM3 = 0;
          if (boosterDailySheet && boosterDailySheet.rows) {
            let totalLps = 0;
            boosterDailySheet.rows.forEach((row: any) => {
              let rowTotalLps = 0;
              if (row.pumpsData) {
                Object.values(row.pumpsData).forEach((pData: any) => {
                  if (pData && pData.flow) {
                    const val = parseFloat(pData.flow);
                    if (!isNaN(val)) rowTotalLps += val;
                  }
                });
              } else {
                const tf = parseFloat(row.totalFlow);
                if (!isNaN(tf)) rowTotalLps = tf;
              }
              totalLps += rowTotalLps;
            });
            boosterWaterM3 = Math.round(totalLps * 3.6 * 10) / 10;
          }

          // E. Avg Voltage
          let avgVoltage = 0;
          if (dailySheet && dailySheet.rows) {
            let voltSum = 0;
            let voltCount = 0;
            dailySheet.rows.forEach((row: any) => {
              if (row.voltage) {
                const val = parseFloat(row.voltage);
                if (!isNaN(val) && val > 0) {
                  voltSum += val;
                  voltCount++;
                }
              }
            });
            avgVoltage = voltCount > 0 ? Math.round(voltSum / voltCount) : 0;
          }

          // F. Running Pumps Count
          const runningPumpsCount = pumps.filter(p => p.status === 'running').length;

          // G. Active Treatment Units Count
          const activeFiltersCount = treatmentUnits.filter(u => u.status === 'active').length;

          details.push({
            station,
            pumps,
            treatmentUnits,
            dailySheet,
            filteredDailySheet,
            washDailySheet,
            boosterDailySheet,
            rawWaterM3,
            filteredWaterM3,
            washWaterM3,
            boosterWaterM3,
            avgVoltage,
            runningPumpsCount,
            activeFiltersCount,
            recentLogsCount: logsCount,
            totalChlorineCylinders,
            activeChlorineCylinders,
            leakingChlorineCylinders,
            activeAlumPumpsCount,
            totalAlumSolutionVolume
          });
        }

        if (active) {
          setStationDetails(details);
          setLoading(false);
        }
      } catch (err: any) {
        console.error("Error generating aggregate station details:", err);
        if (active) {
          setErrorMessage(`حدث خطأ أثناء تجميع وتحليل بيانات المحطات: ${err.message || err}`);
          setLoading(false);
        }
      }
    }

    loadAllStationDetails();
    return () => {
      active = false;
    };
  }, [stations, selectedDate, setErrorMessage]);

  // Export to CSV Function
  const handleExportCSV = () => {
    try {
      let csvContent = "data:text/csv;charset=utf-8,\uFEFF";
      
      // Title
      csvContent += `التقرير الإداري والتحليلي الشامل للمحطات - تاريخ: ${selectedDate}\n\n`;
      
      // Header
      csvContent += "المحطة,عدد المضخات الكلي,المضخات العاملة,إجمالي المياه العكرة (م³),المياه المرشحة (م³),مياه الغسيل (م³),مياه البوستر (م³),متوسط جهد التشغيل (فولت),عدد المرشحات النشطة,أسطوانات الكلور,طلمبات الشبة العاملة,حجم محلول الشبة (م³)\n";
      
      stationDetails.forEach(d => {
        csvContent += `"${d.station.name}",${d.pumps.length},${d.runningPumpsCount},${d.rawWaterM3},${d.filteredWaterM3},${d.washWaterM3},${d.boosterWaterM3},${d.avgVoltage || 'غير متوفر'},${d.activeFiltersCount},${d.totalChlorineCylinders},${d.activeAlumPumpsCount},${d.totalAlumSolutionVolume}\n`;
      });

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute("download", `تقرير_شامل_تحليلي_المحطات_${selectedDate}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setSuccessMessage('تم تصدير التقرير التحليلي الشامل بصيغة CSV بنجاح!');
      setTimeout(() => setSuccessMessage(''), 3000);

      if ((window as any).logUserActivity) {
        (window as any).logUserActivity('export', 'التقرير الشامل للمحطات', `تصدير بيانات المحطات لليوم ${selectedDate} بصيغة CSV`);
      }
    } catch (err: any) {
      setErrorMessage(`حدث خطأ أثناء التصدير: ${err.message}`);
    }
  };

  // Print function
  const handlePrint = () => {
    window.print();
    if ((window as any).logUserActivity) {
      (window as any).logUserActivity('print', 'التقرير الشامل للمحطات', `طباعة التقرير الشامل لجميع المحطات لليوم ${selectedDate}`);
    }
  };

  // Aggregated KPI Calculations
  const totalRawWaterAllStations = stationDetails.reduce((sum, d) => sum + d.rawWaterM3, 0);
  const totalFilteredWaterAllStations = stationDetails.reduce((sum, d) => sum + d.filteredWaterM3, 0);
  const totalWashWaterAllStations = stationDetails.reduce((sum, d) => sum + d.washWaterM3, 0);
  const totalRunningPumpsAllStations = stationDetails.reduce((sum, d) => sum + d.runningPumpsCount, 0);
  const totalPumpsAllStations = stationDetails.reduce((sum, d) => sum + d.pumps.length, 0);
  const totalChlorineCylindersAllStations = stationDetails.reduce((sum, d) => sum + d.totalChlorineCylinders, 0);
  const totalActiveAlumPumpsAllStations = stationDetails.reduce((sum, d) => sum + d.activeAlumPumpsCount, 0);

  const displayedDetails = activeStationId === 'all' 
    ? stationDetails 
    : stationDetails.filter(d => d.station.id === activeStationId);

  return (
    <div className="space-y-6" dir="rtl">
      {/* Dynamic Alerts */}
      {successMessage && (
        <div className="bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 px-4 py-3 rounded-xl flex items-center gap-2 animate-fade-in text-sm no-print">
          <Sparkles className="w-5 h-5 text-emerald-400" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Title & Controls Header */}
      <div className="bg-gradient-to-r from-[#131922] to-[#1a212c] border border-border-custom rounded-2xl p-6 shadow-xl flex flex-col md:flex-row gap-4 items-center justify-between relative overflow-hidden no-print">
        <div className="absolute top-0 right-0 w-40 h-40 bg-brand-cyan/5 rounded-full blur-2xl"></div>
        <div className="relative z-10 text-center md:text-right">
          <div className="flex items-center justify-center md:justify-start gap-2">
            <Building2 className="w-6 h-6 text-brand-cyan" />
            <h2 className="text-lg font-black text-text-main">التقرير التحليلي الشامل والمركز الرئيسي للرقابة الإدارية</h2>
          </div>
          <p className="text-text-dim text-xs mt-1">
            تحليل دقيق ومستفيض لمعدلات الإنتاج، كفاءة الترشيح، جاهزية عناصر الكلور وحقن الشبة، واللوحات الكهربائية لوردية الـ ٢٤ ساعة.
          </p>
        </div>

        {/* Action controls */}
        <div className="flex flex-wrap items-center gap-3 relative z-10 w-full md:w-auto justify-center">
          {/* Date Picker */}
          <div className="bg-[#0e131b] border border-border-custom px-3 py-2 rounded-xl flex items-center gap-2">
            <Calendar className="w-4 h-4 text-brand-cyan" />
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent text-text-main text-xs outline-none cursor-pointer font-bold font-mono"
            />
          </div>

          {/* Export CSV button */}
          <button
            onClick={handleExportCSV}
            className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 px-4 py-2.5 rounded-xl text-xs font-black cursor-pointer flex items-center gap-1.5 transition-all"
          >
            <FileSpreadsheet className="w-4 h-4" />
            تصدير البيانات (CSV)
          </button>

          {/* Print button */}
          <button
            onClick={handlePrint}
            className="bg-brand-cyan/10 hover:bg-brand-cyan/20 text-brand-cyan border border-brand-cyan/20 px-4 py-2.5 rounded-xl text-xs font-black cursor-pointer flex items-center gap-1.5 transition-all"
          >
            <Printer className="w-4 h-4" />
            طباعة التقرير الشامل
          </button>
        </div>
      </div>

      {/* KPI Overviews (All Stations combined) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">المحطات الفعالة</span>
            <span className="text-2xl font-black text-brand-cyan mt-1 block">{stations.length}</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">محطات رئيسية وفرعية</span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-brand-cyan/10 flex items-center justify-center border border-brand-cyan/25">
            <Building2 className="w-5 h-5 text-brand-cyan" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">إنتاجية المياه العكرة</span>
            <span className="text-2xl font-black text-cyan-400 mt-1 block">{totalRawWaterAllStations.toLocaleString('ar-EG')} م³</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">كافة المحطات</span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-cyan-500/10 flex items-center justify-center border border-cyan-500/25">
            <Droplet className="w-5 h-5 text-cyan-400" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">المياه المرشحة المنتجة</span>
            <span className="text-2xl font-black text-emerald-400 mt-1 block">{totalFilteredWaterAllStations.toLocaleString('ar-EG')} م³</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">المرشحات النشطة</span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 flex items-center justify-center border border-emerald-500/25">
            <TrendingUp className="w-5 h-5 text-emerald-400" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">المضخات العكرة المشغلة</span>
            <span className="text-2xl font-black text-brand-amber mt-1 block">{totalRunningPumpsAllStations} / {totalPumpsAllStations}</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">تشغيل كلي</span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-brand-amber/10 flex items-center justify-center border border-brand-amber/25">
            <Zap className="w-5 h-5 text-brand-amber" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">الشبة والكلور</span>
            <span className="text-xl font-black text-purple-400 mt-1 block">{totalChlorineCylindersAllStations} اسطوانة | {totalActiveAlumPumpsAllStations} طلمبة</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">عنابر المعالجة الكيميائية</span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-purple-500/10 flex items-center justify-center border border-purple-500/25">
            <FlaskConical className="w-5 h-5 text-purple-400" />
          </div>
        </div>
      </div>

      {/* Printable Report Header Structure */}
      <div className="hidden print:block text-black bg-white p-6 rounded-none space-y-4 font-sans text-right" dir="rtl">
        <div className="flex justify-between items-center border-b-2 border-black pb-4">
          <div>
            <h1 className="text-xl font-bold">الشركة القابضة لمياه الشرب والصرف الصحي</h1>
            <h2 className="text-base font-semibold">قطاع تكنولوجيا التشغيل والتحليل الرقمي والرقابة الإدارية للمحطات</h2>
          </div>
          <div className="text-left font-mono text-sm leading-relaxed">
            <p>تاريخ طباعة التقرير: {new Date().toLocaleDateString('ar-EG')}</p>
            <p>تاريخ تقرير الوردية المستهدف: {selectedDate}</p>
            <p>مُعد التقرير: {currentUser.name}</p>
          </div>
        </div>
        <h3 className="text-lg font-bold text-center underline my-4">التقرير التحليلي الشامل والبيان المقارن لجميع محطات مياه الشرب</h3>
      </div>

      {/* Main Aggregation Data Table (comparison) */}
      <div className="bg-panel border border-border-custom rounded-2xl shadow-xl overflow-hidden print:border-black print:shadow-none print:bg-white print:text-black">
        <div className="p-4 bg-[#12171f] border-b border-border-custom flex flex-col sm:flex-row gap-3 items-center justify-between print:hidden">
          <h3 className="text-xs font-black text-text-main flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-brand-cyan" />
            جدول المقارنة الفنية والإنتاجية والكيميائية بين المحطات
          </h3>

          {/* Filter by single Station */}
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-text-dim font-bold">تصفية المحطة:</span>
            <select
              value={activeStationId}
              onChange={(e) => setActiveStationId(e.target.value)}
              className="bg-[#0e131b] border border-border-custom rounded-xl px-3 py-1.5 text-xs text-text-main font-bold outline-none cursor-pointer"
            >
              <option value="all">كل المحطات</option>
              {stations.map(st => (
                <option key={st.id} value={st.id}>{st.name}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-16 text-center text-text-dim flex flex-col items-center justify-center gap-3 print:hidden">
            <span className="w-8 h-8 rounded-full border-2 border-brand-cyan border-t-transparent animate-spin"></span>
            <span className="text-xs font-bold">جاري تجميع وجدولة ومقارنة بيانات كافة محطات مياه الشرب...</span>
          </div>
        ) : displayedDetails.length === 0 ? (
          <div className="p-16 text-center text-text-dim flex flex-col items-center justify-center gap-3 print:text-black">
            <Info className="w-8 h-8 text-text-dim/40" />
            <span className="text-xs font-bold">لا تتوفر بيانات للتقرير في هذا اليوم المختار حالياً.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs print:text-black">
              <thead>
                <tr className="bg-[#12171f] border-b border-border-custom text-text-dim font-black print:bg-gray-100 print:text-black print:border-black">
                  <th className="p-3.5 w-40">المحطة</th>
                  <th className="p-3.5 text-center">المضخات العاملة</th>
                  <th className="p-3.5 text-center">المياه العكرة (م³)</th>
                  <th className="p-3.5 text-center">المياه المرشحة (م³)</th>
                  <th className="p-3.5 text-center">مياه الغسيل (م³)</th>
                  <th className="p-3.5 text-center">مياه البوستر (م³)</th>
                  <th className="p-3.5 text-center">متوسط الجهد (فولت)</th>
                  <th className="p-3.5 text-center">المرشحات النشطة</th>
                  <th className="p-3.5 text-center">أسطوانات الكلور والشبة</th>
                  <th className="p-3.5 text-center print:hidden">تحديثات السجل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-custom/40 print:divide-gray-300">
                {displayedDetails.map((d) => (
                  <tr key={d.station.id} className="hover:bg-[#151b24] transition-colors print:hover:bg-transparent">
                    <td className="p-3.5 font-black text-text-main print:text-black text-[13px]">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-brand-cyan print:hidden shrink-0" />
                        <div>
                          <p>{d.station.name}</p>
                          <span className="text-[10px] text-text-dim print:text-gray-600 block font-normal">المشغل: {d.station.operator}</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 text-center font-bold text-text-main print:text-black">
                      <span className="bg-[#0e131b] border border-border-custom px-2.5 py-1 rounded-lg font-mono text-[11px] print:bg-transparent print:border-none">
                        {d.runningPumpsCount} / {d.pumps.length}
                      </span>
                    </td>
                    <td className="p-3.5 text-center font-black text-brand-cyan font-mono text-[13px] print:text-black">
                      {d.rawWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-text-dim font-normal print:text-black">م³</span>
                    </td>
                    <td className="p-3.5 text-center font-black text-emerald-400 font-mono text-[13px] print:text-black">
                      {d.filteredWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-text-dim font-normal print:text-black">م³</span>
                    </td>
                    <td className="p-3.5 text-center font-black text-rose-400 font-mono text-[13px] print:text-black">
                      {d.washWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-text-dim font-normal print:text-black">م³</span>
                    </td>
                    <td className="p-3.5 text-center font-black text-indigo-400 font-mono text-[13px] print:text-black">
                      {d.boosterWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-text-dim font-normal print:text-black">م³</span>
                    </td>
                    <td className="p-3.5 text-center font-bold font-mono text-[12px] text-brand-amber print:text-black">
                      {d.avgVoltage > 0 ? `${d.avgVoltage} فولت` : 'غير متوفر'}
                    </td>
                    <td className="p-3.5 text-center font-bold text-text-main print:text-black">
                      <span className="bg-panel-alt px-2 py-0.5 rounded-full border border-border-custom print:border-none text-[11px]">
                        {d.activeFiltersCount} نشطة
                      </span>
                    </td>
                    <td className="p-3.5 text-center font-bold text-text-main print:text-black">
                      <div className="flex flex-col items-center gap-0.5 text-[10px]">
                        <span className="text-purple-300 font-mono">{d.totalChlorineCylinders} أسطوانة كلور</span>
                        <span className="text-cyan-300 font-mono">{d.activeAlumPumpsCount} طلمبة شبة تعمل</span>
                      </div>
                    </td>
                    <td className="p-3.5 text-center print:hidden">
                      <span className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 px-2 py-1 rounded-lg font-mono text-[11px]">
                        {d.recentLogsCount} عملية
                      </span>
                    </td>
                  </tr>
                ))}

                {/* Aggregated Total Row */}
                {activeStationId === 'all' && (
                  <tr className="bg-[#0e131b] font-black border-t-2 border-border-custom print:bg-gray-200 print:text-black print:border-black">
                    <td className="p-3.5 text-right text-[13px] text-text-main print:text-black">
                      الإجمالي العام لكافة المحطات:
                    </td>
                    <td className="p-3.5 text-center font-mono">
                      {totalRunningPumpsAllStations} مضخة عاملة
                    </td>
                    <td className="p-3.5 text-center font-mono text-[14px] text-brand-cyan print:text-black">
                      {totalRawWaterAllStations.toLocaleString('ar-EG')} م³
                    </td>
                    <td className="p-3.5 text-center font-mono text-[14px] text-emerald-400 print:text-black">
                      {totalFilteredWaterAllStations.toLocaleString('ar-EG')} م³
                    </td>
                    <td className="p-3.5 text-center font-mono text-[14px] text-rose-400 print:text-black">
                      {totalWashWaterAllStations.toLocaleString('ar-EG')} م³
                    </td>
                    <td className="p-3.5 text-center font-mono text-[14px] text-indigo-400 print:text-black">
                      {stationDetails.reduce((sum, d) => sum + d.boosterWaterM3, 0).toLocaleString('ar-EG')} م³
                    </td>
                    <td className="p-3.5 text-center text-text-dim print:text-black font-mono">
                      -
                    </td>
                    <td className="p-3.5 text-center text-text-dim print:text-black">
                      {stationDetails.reduce((sum, d) => sum + d.activeFiltersCount, 0)} نشطة
                    </td>
                    <td className="p-3.5 text-center text-purple-300 font-mono text-[11px] print:text-black">
                      {totalChlorineCylindersAllStations} كلور | {totalActiveAlumPumpsAllStations} شبة
                    </td>
                    <td className="p-3.5 text-center text-text-dim print:hidden">
                      -
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Advanced Chart / Visual Distribution representation (CSS bento layout) */}
      {!loading && displayedDetails.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 no-print">
          {/* Bento Cell 1: Production efficiency breakdown */}
          <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-5 shadow-lg">
            <h3 className="text-xs font-black text-text-main flex items-center gap-1.5 mb-4 border-b border-border-custom/40 pb-2">
              <TrendingUp className="w-4 h-4 text-brand-cyan" />
              مؤشر كفاءة التشغيل (المياه العكرة مقارنة بالمرشحة)
            </h3>
            <div className="space-y-4">
              {displayedDetails.map((d) => {
                const efficiency = d.rawWaterM3 > 0 ? Math.round((d.filteredWaterM3 / d.rawWaterM3) * 100) : 0;
                let efficiencyColor = 'text-emerald-400';
                let progressColor = 'bg-emerald-500';

                if (efficiency < 80) {
                  efficiencyColor = 'text-rose-400';
                  progressColor = 'bg-rose-500';
                } else if (efficiency < 90) {
                  efficiencyColor = 'text-amber-400';
                  progressColor = 'bg-amber-500';
                }

                return (
                  <div key={d.station.id} className="bg-[#0e131b] border border-border-custom/40 rounded-xl p-3.5">
                    <div className="flex justify-between items-center mb-1.5">
                      <span className="text-xs font-black text-text-main">{d.station.name}</span>
                      <span className={`text-xs font-black ${efficiencyColor}`}>{efficiency}% نسبة الفلترة والترشيح</span>
                    </div>
                    <div className="w-full bg-panel rounded-full h-2.5 overflow-hidden">
                      <div 
                        className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                        style={{ width: `${Math.min(100, efficiency)}%` }}
                      ></div>
                    </div>
                    <div className="flex justify-between text-[10px] text-text-dim mt-2 leading-relaxed">
                      <span>الفاقد والمستنفذ في الغسيل: {(d.rawWaterM3 - d.filteredWaterM3 > 0 ? Math.round(d.rawWaterM3 - d.filteredWaterM3) : 0).toLocaleString('ar-EG')} م³</span>
                      <span>سعة الشبكة المحتملة: {d.pumps.length * 1500} م³ / يوم</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bento Cell 2: Quick Operations Checklist & Audit */}
          <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-5 shadow-lg">
            <h3 className="text-xs font-black text-text-main flex items-center gap-1.5 mb-4 border-b border-border-custom/40 pb-2">
              <Zap className="w-4 h-4 text-brand-amber" />
              التحليلات التشخيصية وجودة الإمداد الفني والكيميائي لكافة المواقع
            </h3>
            <div className="space-y-4">
              {displayedDetails.map((d) => {
                const unenteredDailySheet = !d.dailySheet;
                const lowVoltage = d.avgVoltage > 0 && d.avgVoltage < 360;
                const criticalRatio = d.runningPumpsCount === d.pumps.length && d.pumps.length > 0;
                const leakAlert = d.leakingChlorineCylinders > 0;

                return (
                  <div key={d.station.id} className="bg-[#0e131b] border border-border-custom/40 rounded-xl p-3.5 space-y-2.5">
                    <span className="text-xs font-black text-text-main block">{d.station.name}</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div className="flex items-center gap-2 p-2 rounded-lg bg-panel border border-border-custom/50">
                        <span className={unenteredDailySheet ? 'text-rose-500' : 'text-emerald-500'}>●</span>
                        <span className="text-text-dim">حالة السجل اليومي:</span>
                        <span className="font-bold text-text-main pr-1">{unenteredDailySheet ? 'معلق ومفقود!' : 'مكتمل بنجاح'}</span>
                      </div>

                      <div className="flex items-center gap-2 p-2 rounded-lg bg-panel border border-border-custom/50">
                        <span className={lowVoltage ? 'text-rose-500' : 'text-emerald-500'}>●</span>
                        <span className="text-text-dim">الجهد الكهربائي:</span>
                        <span className="font-bold text-text-main pr-1">{lowVoltage ? 'منخفض وحرج!' : 'مستقر وطبيعي'}</span>
                      </div>

                      <div className="flex items-center gap-2 p-2 rounded-lg bg-panel border border-border-custom/50">
                        <span className={criticalRatio ? 'text-amber-500' : 'text-emerald-500'}>●</span>
                        <span className="text-text-dim">معدل تشغيل الطلمبات:</span>
                        <span className="font-bold text-text-main pr-1">{criticalRatio ? 'تشغيل بكامل الطاقة' : 'متوازن وتناوبي'}</span>
                      </div>

                      <div className="flex items-center gap-2 p-2 rounded-lg bg-panel border border-border-custom/50">
                        <span className={leakAlert ? 'text-rose-500' : 'text-emerald-500'}>●</span>
                        <span className="text-text-dim">سلامة عنابر الكلور والشبة:</span>
                        <span className="font-bold text-text-main pr-1">{leakAlert ? 'تنبيه: تسريب كلور!' : 'آمن وسليم 100%'}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Corporate Signatures block for printing */}
      <div className="hidden print:block text-black bg-white p-6 rounded-none mt-20 font-sans text-right" dir="rtl">
        <div className="grid grid-cols-3 gap-12 text-center text-sm font-bold">
          <div>
            <p className="mb-10">إمضاء وتوقيع مهندس المحطة الفرعية</p>
            <p className="border-b border-black w-40 mx-auto"></p>
          </div>
          <div>
            <p className="mb-10">توقيع المراجع الإداري والمدير التنفيذي</p>
            <p className="border-b border-black w-40 mx-auto"></p>
          </div>
          <div>
            <p className="mb-10">توقيع رئيس قطاع تكنولوجيا المعلومات والتشغيل</p>
            <p className="border-b border-black w-40 mx-auto"></p>
          </div>
        </div>
      </div>
    </div>
  );
}
