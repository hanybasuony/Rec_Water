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
    <div className="space-y-3" dir="rtl">
      {/* Dynamic Alerts */}
      {successMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 rounded-xl flex items-center gap-2 text-xs font-bold no-print">
          <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Title & Controls Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex flex-col md:flex-row gap-3 items-center justify-between no-print">
        <div className="text-center md:text-right">
          <div className="flex items-center justify-center md:justify-start gap-2">
            <Building2 className="w-4 h-4 text-sky-700 shrink-0" />
            <h2 className="text-sm font-extrabold text-slate-900">التقرير التحليلي الشامل والمركز الرئيسي للرقابة الإدارية</h2>
          </div>
          <p className="text-slate-500 text-[11px] mt-0.5">
            تحليل دقيق ومستفيض لمعدلات الإنتاج، كفاءة الترشيح، جاهزية عناصر الكلور وحقن الشبة، واللوحات الكهربائية لوردية الـ ٢٤ ساعة.
          </p>
        </div>

        {/* Action controls */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-center shrink-0">
          <div className="bg-slate-50 border border-slate-300 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-sky-700" />
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent text-slate-900 text-xs outline-none cursor-pointer font-bold font-mono tabular-nums"
            />
          </div>

          <button
            onClick={handleExportCSV}
            className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            تصدير البيانات (CSV)
          </button>

          <button
            onClick={handlePrint}
            className="bg-sky-700 hover:bg-sky-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            طباعة التقرير الشامل
          </button>
        </div>
      </div>

      {/* KPI Overviews (All Stations combined) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-2 border-t-sky-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">المحطات الفعالة</span>
            <span className="text-xl font-extrabold text-sky-900 mt-0.5 block tabular-nums">{stations.length}</span>
            <span className="text-[10px] text-slate-500 block">محطات رئيسية وفرعية</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Building2 className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-cyan-50/85 via-white to-white border border-cyan-200 border-t-2 border-t-cyan-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">إنتاجية المياه العكرة</span>
            <span className="text-lg font-extrabold text-cyan-800 mt-0.5 block tabular-nums">{totalRawWaterAllStations.toLocaleString('ar-EG')} م³</span>
            <span className="text-[10px] text-slate-500 block">كافة المحطات</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-cyan-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Droplet className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-2 border-t-emerald-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">المياه المرشحة المنتجة</span>
            <span className="text-lg font-extrabold text-emerald-800 mt-0.5 block tabular-nums">{totalFilteredWaterAllStations.toLocaleString('ar-EG')} م³</span>
            <span className="text-[10px] text-slate-500 block">المرشحات النشطة</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <TrendingUp className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-2 border-t-amber-500 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">المضخات العكرة المشغلة</span>
            <span className="text-xl font-extrabold text-amber-800 mt-0.5 block tabular-nums">{totalRunningPumpsAllStations} / {totalPumpsAllStations}</span>
            <span className="text-[10px] text-slate-500 block">تشغيل كلي</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Zap className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-purple-50/85 via-white to-white border border-purple-200 border-t-2 border-t-purple-600 rounded-xl p-3 flex items-center justify-between shadow-2xs col-span-2 lg:col-span-1">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">الشبة والكلور</span>
            <span className="text-sm font-extrabold text-purple-800 mt-0.5 block tabular-nums">{totalChlorineCylindersAllStations} اسطوانة · {totalActiveAlumPumpsAllStations} طلمبة</span>
            <span className="text-[10px] text-slate-500 block">عنابر المعالجة الكيميائية</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <FlaskConical className="w-4 h-4" />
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
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden print:border-black print:shadow-none print:bg-white print:text-black">
        <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row gap-2 items-center justify-between print:hidden">
          <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-sky-700" />
            جدول المقارنة الفنية والإنتاجية والكيميائية بين المحطات
          </h3>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-600 font-bold">تصفية المحطة:</span>
            <select
              value={activeStationId}
              onChange={(e) => setActiveStationId(e.target.value)}
              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-900 font-bold outline-none focus:border-sky-600 cursor-pointer"
            >
              <option value="all">كل المحطات</option>
              {stations.map(st => (
                <option key={st.id} value={st.id}>{st.name}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-slate-500 flex flex-col items-center justify-center gap-2.5 print:hidden">
            <span className="w-6 h-6 rounded-full border-2 border-sky-700 border-t-transparent animate-spin"></span>
            <span className="text-xs font-bold">جاري تجميع وجدولة ومقارنة بيانات كافة محطات مياه الشرب...</span>
          </div>
        ) : displayedDetails.length === 0 ? (
          <div className="p-10 text-center text-slate-500 flex flex-col items-center justify-center gap-2 print:text-black">
            <Info className="w-6 h-6 text-slate-400" />
            <span className="text-xs font-bold">لا تتوفر بيانات للتقرير في هذا اليوم المختار حالياً.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs print:text-black">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-extrabold print:bg-gray-100 print:text-black print:border-black">
                  <th className="py-2.5 px-3 w-40">المحطة</th>
                  <th className="py-2.5 px-3 text-center">المضخات العاملة</th>
                  <th className="py-2.5 px-3 text-center">المياه العكرة (م³)</th>
                  <th className="py-2.5 px-3 text-center">المياه المرشحة (م³)</th>
                  <th className="py-2.5 px-3 text-center">مياه الغسيل (م³)</th>
                  <th className="py-2.5 px-3 text-center">مياه البوستر (م³)</th>
                  <th className="py-2.5 px-3 text-center">متوسط الجهد (فولت)</th>
                  <th className="py-2.5 px-3 text-center">المرشحات النشطة</th>
                  <th className="py-2.5 px-3 text-center">أسطوانات الكلور والشبة</th>
                  <th className="py-2.5 px-3 text-center print:hidden">تحديثات السجل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 print:divide-gray-300">
                {displayedDetails.map((d) => (
                  <tr key={d.station.id} className="hover:bg-slate-50 transition-colors print:hover:bg-transparent">
                    <td className="py-2.5 px-3 font-extrabold text-slate-900 print:text-black text-xs">
                      <div className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-sky-700 print:hidden shrink-0" />
                        <div>
                          <p>{d.station.name}</p>
                          <span className="text-[10px] text-slate-500 print:text-gray-600 block font-normal">المشغل: {d.station.operator}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold text-slate-800 print:text-black tabular-nums">
                      <span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md font-mono text-[11px] print:bg-transparent print:border-none">
                        {d.runningPumpsCount} / {d.pumps.length}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-extrabold text-sky-800 font-mono text-xs tabular-nums print:text-black">
                      {d.rawWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-slate-500 font-normal print:text-black">م³</span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-extrabold text-emerald-700 font-mono text-xs tabular-nums print:text-black">
                      {d.filteredWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-slate-500 font-normal print:text-black">م³</span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-extrabold text-rose-700 font-mono text-xs tabular-nums print:text-black">
                      {d.washWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-slate-500 font-normal print:text-black">م³</span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-extrabold text-indigo-700 font-mono text-xs tabular-nums print:text-black">
                      {d.boosterWaterM3.toLocaleString('ar-EG')} <span className="text-[10px] text-slate-500 font-normal print:text-black">م³</span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold font-mono text-xs text-amber-700 tabular-nums print:text-black">
                      {d.avgVoltage > 0 ? `${d.avgVoltage} فولت` : 'غير متوفر'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold text-slate-800 print:text-black tabular-nums">
                      <span className="bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 print:border-none text-[11px]">
                        {d.activeFiltersCount} نشطة
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold text-slate-800 print:text-black tabular-nums">
                      <div className="flex flex-col items-center gap-0.5 text-[10px]">
                        <span className="text-purple-700 font-mono">{d.totalChlorineCylinders} أسطوانة كلور</span>
                        <span className="text-sky-700 font-mono">{d.activeAlumPumpsCount} طلمبة شبة تعمل</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center print:hidden tabular-nums">
                      <span className="bg-sky-50 text-sky-800 border border-sky-200 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold">
                        {d.recentLogsCount} عملية
                      </span>
                    </td>
                  </tr>
                ))}

                {/* Aggregated Total Row */}
                {activeStationId === 'all' && (
                  <tr className="bg-slate-100 font-extrabold border-t-2 border-slate-300 print:bg-gray-200 print:text-black print:border-black tabular-nums">
                    <td className="py-2.5 px-3 text-right text-xs text-slate-900 print:text-black">
                      الإجمالي العام لكافة المحطات:
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-800">
                      {totalRunningPumpsAllStations} مضخة عاملة
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-xs text-sky-800 print:text-black">
                      {totalRawWaterAllStations.toLocaleString('ar-EG')} م³
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-xs text-emerald-700 print:text-black">
                      {totalFilteredWaterAllStations.toLocaleString('ar-EG')} م³
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-xs text-rose-700 print:text-black">
                      {totalWashWaterAllStations.toLocaleString('ar-EG')} م³
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-xs text-indigo-700 print:text-black">
                      {stationDetails.reduce((sum, d) => sum + d.boosterWaterM3, 0).toLocaleString('ar-EG')} م³
                    </td>
                    <td className="py-2.5 px-3 text-center text-slate-500 print:text-black font-mono">
                      -
                    </td>
                    <td className="py-2.5 px-3 text-center text-slate-700 print:text-black">
                      {stationDetails.reduce((sum, d) => sum + d.activeFiltersCount, 0)} نشطة
                    </td>
                    <td className="py-2.5 px-3 text-center text-purple-800 font-mono text-[11px] print:text-black">
                      {totalChlorineCylindersAllStations} كلور · {totalActiveAlumPumpsAllStations} شبة
                    </td>
                    <td className="py-2.5 px-3 text-center text-slate-500 print:hidden">
                      -
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Visual Distribution */}
      {!loading && displayedDetails.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 no-print">
          {/* Production efficiency breakdown */}
          <div className="bg-gradient-to-b from-emerald-50/40 via-white to-white border border-emerald-200/80 border-t-[3px] border-t-emerald-600 rounded-xl p-3.5 shadow-2xs">
            <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-2 mb-3 border-b border-emerald-200/70 pb-2">
              <span className="p-1 bg-emerald-600 text-white rounded-md shadow-2xs">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
              مؤشر كفاءة التشغيل (المياه العكرة مقارنة بالمرشحة)
            </h3>
            <div className="space-y-2.5">
              {displayedDetails.map((d) => {
                const efficiency = d.rawWaterM3 > 0 ? Math.round((d.filteredWaterM3 / d.rawWaterM3) * 100) : 0;
                let efficiencyColor = 'text-emerald-700';
                let progressColor = 'bg-emerald-600';

                if (efficiency < 80) {
                  efficiencyColor = 'text-rose-700';
                  progressColor = 'bg-rose-600';
                } else if (efficiency < 90) {
                  efficiencyColor = 'text-amber-700';
                  progressColor = 'bg-amber-600';
                }

                return (
                  <div key={d.station.id} className="bg-white border border-slate-200/90 rounded-lg p-2.5 shadow-2xs">
                    <div className="flex justify-between items-center mb-1.5">
                      <span className="text-xs font-extrabold text-slate-900">{d.station.name}</span>
                      <span className={`text-xs font-extrabold tabular-nums ${efficiencyColor}`}>{efficiency}% نسبة الفلترة والترشيح</span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                      <div 
                        className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                        style={{ width: `${Math.min(100, efficiency)}%` }}
                      ></div>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 mt-1.5 tabular-nums">
                      <span>الفاقد والمستنفذ في الغسيل: {(d.rawWaterM3 - d.filteredWaterM3 > 0 ? Math.round(d.rawWaterM3 - d.filteredWaterM3) : 0).toLocaleString('ar-EG')} م³</span>
                      <span>سعة الشبكة المحتملة: {d.pumps.length * 1500} م³ / يوم</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Quick Operations Checklist & Audit */}
          <div className="bg-gradient-to-b from-amber-50/40 via-white to-white border border-amber-200/80 border-t-[3px] border-t-amber-500 rounded-xl p-3.5 shadow-2xs">
            <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-2 mb-3 border-b border-amber-200/70 pb-2">
              <span className="p-1 bg-amber-500 text-white rounded-md shadow-2xs">
                <Zap className="w-3.5 h-3.5" />
              </span>
              التحليلات التشخيصية وجودة الإمداد الفني والكيميائي لكافة المواقع
            </h3>
            <div className="space-y-2.5">
              {displayedDetails.map((d) => {
                const unenteredDailySheet = !d.dailySheet;
                const lowVoltage = d.avgVoltage > 0 && d.avgVoltage < 360;
                const criticalRatio = d.runningPumpsCount === d.pumps.length && d.pumps.length > 0;
                const leakAlert = d.leakingChlorineCylinders > 0;

                return (
                  <div key={d.station.id} className="bg-white border border-slate-200/90 rounded-lg p-2.5 space-y-2 shadow-2xs">
                    <span className="text-xs font-extrabold text-slate-900 block">{d.station.name}</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      <div className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${unenteredDailySheet ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/60 border-emerald-200'}`}>
                        <span className="text-slate-700 font-semibold">حالة السجل اليومي:</span>
                        <span className={`font-bold ${unenteredDailySheet ? 'text-rose-700' : 'text-emerald-800'}`}>
                          {unenteredDailySheet ? 'معلق ومفقود' : 'مكتمل بنجاح'}
                        </span>
                      </div>

                      <div className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${lowVoltage ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/60 border-emerald-200'}`}>
                        <span className="text-slate-700 font-semibold">الجهد الكهربائي:</span>
                        <span className={`font-bold ${lowVoltage ? 'text-rose-700' : 'text-emerald-800'}`}>
                          {lowVoltage ? 'منخفض وحرج' : 'مستقر وطبيعي'}
                        </span>
                      </div>

                      <div className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${criticalRatio ? 'bg-amber-50/70 border-amber-200' : 'bg-emerald-50/60 border-emerald-200'}`}>
                        <span className="text-slate-700 font-semibold">معدل تشغيل الطلمبات:</span>
                        <span className={`font-bold ${criticalRatio ? 'text-amber-800' : 'text-emerald-800'}`}>
                          {criticalRatio ? 'تشغيل بكامل الطاقة' : 'متوازن وتناوبي'}
                        </span>
                      </div>

                      <div className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${leakAlert ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/60 border-emerald-200'}`}>
                        <span className="text-slate-700 font-semibold">سلامة عنابر الكلور:</span>
                        <span className={`font-bold ${leakAlert ? 'text-rose-700' : 'text-emerald-800'}`}>
                          {leakAlert ? 'تنبيه: تسريب كلور' : 'آمن وسليم 100%'}
                        </span>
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
