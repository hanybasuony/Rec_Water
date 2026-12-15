import React, { useState, useEffect, useCallback } from 'react';
import {
  Building2,
  Droplet,
  Zap,
  Printer,
  FileSpreadsheet,
  Activity,
  TrendingUp,
  Calendar,
  Info,
  Sparkles,
  FlaskConical,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import {
  collection,
  getDocs,
  getDoc,
  getCountFromServer,
  doc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Station, AppUser, Pump, TreatmentUnit, UserPermissions } from '../types';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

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
  hasPartialError?: boolean;
}

interface AdminReportTabProps {
  stations: Station[];
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  currentUser: AppUser;
  setErrorMessage: (msg: string) => void;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
}

function computeDailySheetM3(sheet: any, includeLegacyPumpKeys = false): number {
  if (!sheet || !Array.isArray(sheet.rows)) return 0;
  let totalLps = 0;
  sheet.rows.forEach((row: any) => {
    let rowTotalLps = 0;
    if (row?.pumpsData && typeof row.pumpsData === 'object') {
      Object.values(row.pumpsData).forEach((pData: any) => {
        if (pData && pData.flow !== undefined && pData.flow !== '') {
          const val = parseFloat(pData.flow);
          if (!isNaN(val)) rowTotalLps += val;
        }
      });
    } else {
      const tf = parseFloat(row?.totalFlow);
      if (!isNaN(tf) && tf > 0) {
        rowTotalLps = tf;
      } else if (includeLegacyPumpKeys) {
        ['pump1Flow', 'pump2Flow', 'pump3Flow'].forEach((key) => {
          const val = parseFloat(row?.[key]);
          if (!isNaN(val)) rowTotalLps += val;
        });
      }
    }
    totalLps += rowTotalLps;
  });
  return Math.round(totalLps * 3.6 * 10) / 10;
}

export function AdminReportTab({
  stations,
  selectedDate,
  setSelectedDate,
  currentUser,
  setErrorMessage,
  permissions,
  logoUrl,
  isEmbedded = false,
}: AdminReportTabProps) {
  const canExportPrint = permissions?.actions.exportAndPrint ?? true;
  const [stationDetails, setStationDetails] = useState<StationDetail[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [activeStationId, setActiveStationId] = useState<string>('all');
  const [successMessage, setSuccessMessage] = useState<string>('');
  const [refreshToken, setRefreshToken] = useState<number>(0);

  const fetchSingleStationDetail = useCallback(
    async (station: Station): Promise<StationDetail> => {
      const basePath = `stations/${station.id}`;
      const [
        pumpsRes,
        unitsRes,
        dailySheetRes,
        filteredSheetRes,
        washSheetRes,
        boosterSheetRes,
        logsCountRes,
        chlorineRes,
        alumDosingRes,
        alumLiftingRes,
        alumTanksRes,
      ] = await Promise.allSettled([
        getDocs(collection(db, 'stations', station.id, 'pumps')),
        getDocs(collection(db, 'stations', station.id, 'treatmentUnits')),
        getDoc(doc(db, 'stations', station.id, 'daily_sheets', selectedDate)),
        getDoc(doc(db, 'stations', station.id, 'filtered_daily_sheets', selectedDate)),
        getDoc(doc(db, 'stations', station.id, 'wash_daily_sheets', selectedDate)),
        getDoc(doc(db, 'stations', station.id, 'booster_daily_sheets', selectedDate)),
        getCountFromServer(collection(db, 'stations', station.id, 'activityLogs')),
        getDocs(collection(db, 'stations', station.id, 'chlorineCylinders')),
        getDocs(collection(db, 'stations', station.id, 'alumDosingPumps')),
        getDocs(collection(db, 'stations', station.id, 'alumLiftingPumps')),
        getDocs(collection(db, 'stations', station.id, 'alumSolutionTanks')),
      ]);

      let hasPartialError = false;
      const checkRejected = (res: PromiseSettledResult<any>, subPath: string, op: OperationType) => {
        if (res.status === 'rejected') {
          hasPartialError = true;
          const msg = res.reason instanceof Error ? res.reason.message : String(res.reason);
          if (msg.includes('Missing or insufficient permissions')) {
            try {
              handleFirestoreError(res.reason, op, `${basePath}/${subPath}`);
            } catch {
              // Logged with structured FirestoreErrorInfo without breaking peer stations
            }
          }
        }
      };

      checkRejected(pumpsRes, 'pumps', OperationType.LIST);
      checkRejected(unitsRes, 'treatmentUnits', OperationType.LIST);
      checkRejected(dailySheetRes, `daily_sheets/${selectedDate}`, OperationType.GET);
      checkRejected(filteredSheetRes, `filtered_daily_sheets/${selectedDate}`, OperationType.GET);
      checkRejected(washSheetRes, `wash_daily_sheets/${selectedDate}`, OperationType.GET);
      checkRejected(boosterSheetRes, `booster_daily_sheets/${selectedDate}`, OperationType.GET);
      checkRejected(logsCountRes, 'activityLogs', OperationType.LIST);
      checkRejected(chlorineRes, 'chlorineCylinders', OperationType.LIST);
      checkRejected(alumDosingRes, 'alumDosingPumps', OperationType.LIST);
      checkRejected(alumLiftingRes, 'alumLiftingPumps', OperationType.LIST);
      checkRejected(alumTanksRes, 'alumSolutionTanks', OperationType.LIST);

      const pumps: Pump[] = [];
      if (pumpsRes.status === 'fulfilled') {
        pumpsRes.value.forEach((d) => pumps.push({ id: d.id, ...d.data() } as Pump));
      }

      const treatmentUnits: TreatmentUnit[] = [];
      if (unitsRes.status === 'fulfilled') {
        unitsRes.value.forEach((d) => treatmentUnits.push({ id: d.id, ...d.data() } as TreatmentUnit));
      }

      const dailySheet =
        dailySheetRes.status === 'fulfilled' && dailySheetRes.value.exists()
          ? dailySheetRes.value.data()
          : null;
      const filteredDailySheet =
        filteredSheetRes.status === 'fulfilled' && filteredSheetRes.value.exists()
          ? filteredSheetRes.value.data()
          : null;
      const washDailySheet =
        washSheetRes.status === 'fulfilled' && washSheetRes.value.exists()
          ? washSheetRes.value.data()
          : null;
      const boosterDailySheet =
        boosterSheetRes.status === 'fulfilled' && boosterSheetRes.value.exists()
          ? boosterSheetRes.value.data()
          : null;

      let logsCount = 0;
      if (logsCountRes.status === 'fulfilled') {
        logsCount = logsCountRes.value.data().count || 0;
      }

      let totalChlorineCylinders = 0;
      let activeChlorineCylinders = 0;
      let leakingChlorineCylinders = 0;
      if (chlorineRes.status === 'fulfilled') {
        totalChlorineCylinders = chlorineRes.value.size;
        chlorineRes.value.forEach((d) => {
          const cData = d.data();
          if (
            cData.status === 'in_service' ||
            cData.status === 'in_use' ||
            cData.status === 'full'
          ) {
            activeChlorineCylinders++;
          }
          if (cData.leakCheckStatus === 'leak' || cData.hasLeak === true) {
            leakingChlorineCylinders++;
          }
        });
      }

      let activeAlumPumpsCount = 0;
      if (alumDosingRes.status === 'fulfilled') {
        alumDosingRes.value.forEach((d) => {
          if (d.data().status === 'running') activeAlumPumpsCount++;
        });
      }
      if (alumLiftingRes.status === 'fulfilled') {
        alumLiftingRes.value.forEach((d) => {
          if (d.data().status === 'running') activeAlumPumpsCount++;
        });
      }

      let totalAlumSolutionVolume = 0;
      if (alumTanksRes.status === 'fulfilled') {
        alumTanksRes.value.forEach((d) => {
          const tData = d.data();
          if (tData.currentLiters !== undefined && tData.currentLiters !== null) {
            const liters = parseFloat(String(tData.currentLiters));
            if (!isNaN(liters)) totalAlumSolutionVolume += liters / 1000;
          } else {
            const vol = parseFloat(String(tData.currentVolume || '0'));
            if (!isNaN(vol)) totalAlumSolutionVolume += vol;
          }
        });
      }
      totalAlumSolutionVolume = Math.round(totalAlumSolutionVolume * 100) / 100;

      const rawWaterM3 = computeDailySheetM3(dailySheet, true);
      const filteredWaterM3 = computeDailySheetM3(filteredDailySheet, false);
      const washWaterM3 = computeDailySheetM3(washDailySheet, false);
      const boosterWaterM3 = computeDailySheetM3(boosterDailySheet, false);

      let avgVoltage = 0;
      if (dailySheet && Array.isArray(dailySheet.rows)) {
        let voltSum = 0;
        let voltCount = 0;
        dailySheet.rows.forEach((row: any) => {
          if (row?.voltage) {
            const val = parseFloat(row.voltage);
            if (!isNaN(val) && val > 0) {
              voltSum += val;
              voltCount++;
            }
          }
        });
        avgVoltage = voltCount > 0 ? Math.round(voltSum / voltCount) : 0;
      }

      return {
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
        runningPumpsCount: pumps.filter((p) => p.status === 'running').length,
        activeFiltersCount: treatmentUnits.filter((u) => u.status === 'active').length,
        recentLogsCount: logsCount,
        totalChlorineCylinders,
        activeChlorineCylinders,
        leakingChlorineCylinders,
        activeAlumPumpsCount,
        totalAlumSolutionVolume,
        hasPartialError,
      };
    },
    [selectedDate]
  );

  useEffect(() => {
    let active = true;

    async function loadAllStationDetails() {
      if (!stations || stations.length === 0) {
        if (active) {
          setStationDetails([]);
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setLoadError('');

      try {
        const settled = await Promise.allSettled(
          stations.map((station) => fetchSingleStationDetail(station))
        );

        if (!active) return;

        const details: StationDetail[] = [];
        let failedStations = 0;

        settled.forEach((res) => {
          if (res.status === 'fulfilled') {
            details.push(res.value);
            if (res.value.hasPartialError) failedStations++;
          } else {
            failedStations++;
          }
        });

        setStationDetails(details);
        if (failedStations > 0 && details.length === 0) {
          setLoadError('تعذر تحميل بيانات جدول المقارنة للمحطات. يرجى التحقق من الصلاحيات أو الاتصال ثم إعادة المحاولة.');
        } else if (failedStations > 0) {
          setLoadError('تم تحميل جدول المقارنة مع تعذر جلب بعض السجلات الفرعية لإحدى المحطات.');
        }
      } catch (err: any) {
        console.error('Error generating aggregate station details:', err);
        if (active) {
          const msg = `حدث خطأ أثناء تجميع وتحليل بيانات المحطات: ${err?.message || err}`;
          setLoadError(msg);
          setErrorMessage(msg);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadAllStationDetails();
    return () => {
      active = false;
    };
  }, [stations, selectedDate, refreshToken, fetchSingleStationDetail, setErrorMessage]);

  const handleExportCSV = () => {
    try {
      let csvContent = 'data:text/csv;charset=utf-8,\uFEFF';
      csvContent += `التقرير الإداري والتحليلي الشامل للمحطات - تاريخ: ${selectedDate}\n\n`;
      csvContent +=
        'المحطة,عدد المضخات الكلي,المضخات العاملة,إجمالي المياه العكرة (م³),المياه المرشحة (م³),مياه الغسيل (م³),مياه البوستر (م³),متوسط جهد التشغيل (فولت),عدد المرشحات النشطة,أسطوانات الكلور,طلمبات الشبة العاملة,حجم محلول الشبة (م³)\n';

      stationDetails.forEach((d) => {
        csvContent += `"${d.station.name}",${d.pumps.length},${d.runningPumpsCount},${d.rawWaterM3},${d.filteredWaterM3},${d.washWaterM3},${d.boosterWaterM3},${d.avgVoltage || 'غير متوفر'},${d.activeFiltersCount},${d.totalChlorineCylinders},${d.activeAlumPumpsCount},${d.totalAlumSolutionVolume}\n`;
      });

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `تقرير_شامل_تحليلي_المحطات_${selectedDate}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setSuccessMessage('تم تصدير التقرير التحليلي الشامل بصيغة CSV بنجاح!');
      setTimeout(() => setSuccessMessage(''), 3000);

      if ((window as any).logUserActivity) {
        (window as any).logUserActivity(
          'export',
          'التقرير الشامل للمحطات',
          `تصدير بيانات المحطات لليوم ${selectedDate} بصيغة CSV`
        );
      }
    } catch (err: any) {
      setErrorMessage(`حدث خطأ أثناء التصدير: ${err.message}`);
    }
  };

  const handlePrint = () => {
    triggerInstitutionalPrint({
      isEmbedded,
      setErrorMessage,
      sectionTitle: 'التقرير الشامل للمحطات',
      details: `طباعة التقرير الشامل لجميع المحطات لليوم ${selectedDate}`,
    });
  };

  const totalRawWaterAllStations = stationDetails.reduce((sum, d) => sum + d.rawWaterM3, 0);
  const totalFilteredWaterAllStations = stationDetails.reduce((sum, d) => sum + d.filteredWaterM3, 0);
  const totalRunningPumpsAllStations = stationDetails.reduce((sum, d) => sum + d.runningPumpsCount, 0);
  const totalPumpsAllStations = stationDetails.reduce((sum, d) => sum + d.pumps.length, 0);
  const totalChlorineCylindersAllStations = stationDetails.reduce(
    (sum, d) => sum + d.totalChlorineCylinders,
    0
  );
  const totalActiveAlumPumpsAllStations = stationDetails.reduce(
    (sum, d) => sum + d.activeAlumPumpsCount,
    0
  );

  const displayedDetails =
    activeStationId === 'all'
      ? stationDetails
      : stationDetails.filter((d) => d.station.id === activeStationId);

  return (
    <div className="space-y-3" dir="rtl">
      {successMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 rounded-xl flex items-center gap-2 text-xs font-bold no-print">
          <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {loadError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 px-3.5 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold no-print">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setRefreshToken((t) => t + 1)}
            className="bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Title & Controls Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex flex-col md:flex-row gap-3 items-center justify-between no-print">
        <div className="text-center md:text-right">
          <div className="flex items-center justify-center md:justify-start gap-2">
            <Building2 className="w-4 h-4 text-sky-700 shrink-0" />
            <h2 className="text-sm font-extrabold text-slate-900">
              التقرير التحليلي الشامل والمركز الرئيسي للرقابة الإدارية
            </h2>
          </div>
          <p className="text-slate-500 text-[11px] mt-0.5">
            تحليل دقيق لمعدلات الإنتاج، كفاءة الترشيح، جاهزية عناصر الكلور وحقن الشبة، واللوحات الكهربائية لوردية الـ ٢٤ ساعة.
          </p>
        </div>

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
            type="button"
            onClick={() => setRefreshToken((t) => t + 1)}
            disabled={loading}
            className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-300 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>

          {canExportPrint && (
            <>
              <button
                type="button"
                onClick={handleExportCSV}
                className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                تصدير (CSV)
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="bg-sky-700 hover:bg-sky-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة التقرير المؤسسي
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Overviews */}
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
            <span className="text-lg font-extrabold text-cyan-800 mt-0.5 block tabular-nums">
              {totalRawWaterAllStations.toLocaleString('ar-EG')} م³
            </span>
            <span className="text-[10px] text-slate-500 block">كافة المحطات</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-cyan-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Droplet className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-2 border-t-emerald-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">المياه المرشحة المنتجة</span>
            <span className="text-lg font-extrabold text-emerald-800 mt-0.5 block tabular-nums">
              {totalFilteredWaterAllStations.toLocaleString('ar-EG')} م³
            </span>
            <span className="text-[10px] text-slate-500 block">المرشحات النشطة</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <TrendingUp className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-2 border-t-amber-500 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">المضخات العكرة المشغلة</span>
            <span className="text-xl font-extrabold text-amber-800 mt-0.5 block tabular-nums">
              {totalRunningPumpsAllStations} / {totalPumpsAllStations}
            </span>
            <span className="text-[10px] text-slate-500 block">تشغيل كلي</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Zap className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-purple-50/85 via-white to-white border border-purple-200 border-t-2 border-t-purple-600 rounded-xl p-3 flex items-center justify-between shadow-2xs col-span-2 lg:col-span-1">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">الشبة والكلور</span>
            <span className="text-sm font-extrabold text-purple-800 mt-0.5 block tabular-nums">
              {totalChlorineCylindersAllStations} اسطوانة · {totalActiveAlumPumpsAllStations} طلمبة
            </span>
            <span className="text-[10px] text-slate-500 block">عنابر المعالجة الكيميائية</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <FlaskConical className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Printable Institutional Layout Wrapper (Repeats Header & Footer on Every Page) */}
      <PrintReportLayout
        docCode="WOLS-ADM-01"
        title="التقرير الإداري والتحليلي الشامل والبيان المقارن للمحطات"
        subtitle="مقارنة معدلات الإنتاج وكفاءة الترشيح والجهد الكهربائي وجاهزية الكلور والشبة لوردية ٢٤ ساعة"
        stationName={
          activeStationId === 'all'
            ? 'كافة محطات الشركة'
            : stations.find((s) => s.id === activeStationId)?.name || 'محطة محددة'
        }
        reportDate={selectedDate}
        preparedBy={currentUser.name}
        logoUrl={logoUrl}
        classification="وثيقة رقابة إدارية عليا"
      >
        <div className="hidden print:block printable-report-sheet bg-white text-slate-900 p-0 mb-1.5" dir="rtl">
          <div className="border-2 border-sky-950 border-t-[3px] border-t-sky-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-5 print-grid-cols-5 text-center tabular-nums mb-1.5 bg-white">
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">المحطات المشمولة</span>
              <span className="text-[13px] font-black text-sky-950">
                {displayedDetails.length} / {stations.length}
              </span>
            </div>
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">إجمالي المياه العكرة</span>
              <span className="text-[13px] font-black text-sky-900">
                {totalRawWaterAllStations.toLocaleString('ar-EG')} م³
              </span>
            </div>
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">إجمالي المياه المرشحة</span>
              <span className="text-[13px] font-black text-emerald-800">
                {totalFilteredWaterAllStations.toLocaleString('ar-EG')} م³
              </span>
            </div>
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">المضخات العاملة</span>
              <span className="text-[13px] font-black text-amber-800">
                {totalRunningPumpsAllStations} / {totalPumpsAllStations}
              </span>
            </div>
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">أسطوانات الكلور / الشبة</span>
              <span className="text-[13px] font-black text-purple-800">
                {totalChlorineCylindersAllStations} كلور · {totalActiveAlumPumpsAllStations} شبة
              </span>
            </div>
          </div>

          <h3 className="text-[12px] font-black text-sky-950 border-b-2 border-sky-800 pb-0.5 mb-1">
            أولاً: جدول المقارنة الفنية والإنتاجية والكيميائية بين المحطات
          </h3>
        </div>

        {/* Main Aggregation Data Table (comparison) */}
        <div className="bg-white border-2 border-sky-900/70 rounded-xl shadow-2xs overflow-hidden print:rounded-none print:border-none print:shadow-none print:bg-transparent">
          <div className="px-3.5 py-2.5 bg-slate-50 border-b-2 border-sky-800/30 flex flex-col sm:flex-row gap-2 items-center justify-between print:hidden">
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
              {stations.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-4 space-y-2.5 print:hidden">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
            <div className="pt-2 text-center text-slate-500 text-xs font-bold">
              جاري تجميع ومقارنة بيانات المحطات بالتوازي...
            </div>
          </div>
        ) : displayedDetails.length === 0 ? (
          <div className="p-10 text-center text-slate-500 flex flex-col items-center justify-center gap-2.5 print:text-black">
            <Info className="w-6 h-6 text-slate-400" />
            <span className="text-xs font-bold">لا تتوفر بيانات للتقرير في هذا اليوم المختار حالياً.</span>
            <button
              type="button"
              onClick={() => setRefreshToken((t) => t + 1)}
              className="bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer no-print"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              إعادة تحميل الجدول
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Responsive Card View */}
            <div className="md:hidden divide-y divide-slate-200 print:hidden">
              {displayedDetails.map((d) => (
                <div key={`mobile-${d.station.id}`} className="p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Building2 className="w-4 h-4 text-sky-700 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 truncate">{d.station.name}</p>
                        <p className="text-[10px] text-slate-500 truncate">المشغل: {d.station.operator}</p>
                      </div>
                    </div>
                    <span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold tabular-nums shrink-0">
                      {d.runningPumpsCount} / {d.pumps.length} مضخة
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                    <div className="bg-sky-50/70 border border-sky-200/70 rounded-lg p-2">
                      <span className="text-[10px] text-slate-600 block">المياه العكرة</span>
                      <strong className="font-mono text-sky-800">{d.rawWaterM3.toLocaleString('ar-EG')} م³</strong>
                    </div>
                    <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-lg p-2">
                      <span className="text-[10px] text-slate-600 block">المياه المرشحة</span>
                      <strong className="font-mono text-emerald-700">{d.filteredWaterM3.toLocaleString('ar-EG')} م³</strong>
                    </div>
                    <div className="bg-rose-50/60 border border-rose-200/70 rounded-lg p-2">
                      <span className="text-[10px] text-slate-600 block">مياه الغسيل / البوستر</span>
                      <strong className="font-mono text-rose-700">
                        {d.washWaterM3.toLocaleString('ar-EG')} / {d.boosterWaterM3.toLocaleString('ar-EG')} م³
                      </strong>
                    </div>
                    <div className="bg-amber-50/60 border border-amber-200/70 rounded-lg p-2">
                      <span className="text-[10px] text-slate-600 block">الجهد / المرشحات</span>
                      <strong className="font-mono text-amber-800">
                        {d.avgVoltage > 0 ? `${d.avgVoltage} ف` : '—'} · {d.activeFiltersCount} نشطة
                      </strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop & Print Data Table */}
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-sky-100/80 border-b-2 border-sky-800 text-sky-950 font-black print:bg-transparent print:border-b-2 print:border-sky-950">
                    <th className="py-2.5 px-3 w-40 border-l border-slate-300">المحطة</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">المضخات العاملة</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">المياه العكرة (م³)</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">المياه المرشحة (م³)</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">مياه الغسيل (م³)</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">مياه البوستر (م³)</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">متوسط الجهد (فولت)</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">المرشحات النشطة</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-300">أسطوانات الكلور والشبة</th>
                    <th className="py-2.5 px-3 text-center print:hidden">تحديثات السجل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {displayedDetails.map((d) => (
                    <tr key={d.station.id} className="hover:bg-sky-50/40 transition-colors print:hover:bg-transparent">
                      <td className="py-2.5 px-3 font-extrabold text-slate-950 text-xs border-l border-slate-300">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-sky-700 print:hidden shrink-0" />
                          <div>
                            <p className="text-sky-950 font-black">{d.station.name}</p>
                            <span className="text-[10.5px] text-slate-700 block font-bold">
                              المشغل: {d.station.operator}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-slate-900 tabular-nums border-l border-slate-300">
                        <span className="bg-slate-100 border border-slate-300 px-2 py-0.5 rounded-md font-mono text-[11px] print:bg-transparent print:border-none text-slate-950">
                          {d.runningPumpsCount} / {d.pumps.length}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-sky-900 font-mono text-xs tabular-nums border-l border-slate-300">
                        {d.rawWaterM3.toLocaleString('ar-EG')}{' '}
                        <span className="text-[10.5px] text-slate-700 font-semibold">م³</span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-emerald-800 font-mono text-xs tabular-nums border-l border-slate-300">
                        {d.filteredWaterM3.toLocaleString('ar-EG')}{' '}
                        <span className="text-[10.5px] text-slate-700 font-semibold">م³</span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-rose-800 font-mono text-xs tabular-nums border-l border-slate-300">
                        {d.washWaterM3.toLocaleString('ar-EG')}{' '}
                        <span className="text-[10.5px] text-slate-700 font-semibold">م³</span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-indigo-800 font-mono text-xs tabular-nums border-l border-slate-300">
                        {d.boosterWaterM3.toLocaleString('ar-EG')}{' '}
                        <span className="text-[10.5px] text-slate-700 font-semibold">م³</span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold font-mono text-xs text-amber-800 tabular-nums border-l border-slate-300">
                        {d.avgVoltage > 0 ? `${d.avgVoltage} فولت` : <span className="text-slate-600 font-semibold">غير متوفر</span>}
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-teal-900 tabular-nums border-l border-slate-300">
                        <span className="bg-slate-100 px-2 py-0.5 rounded-md border border-slate-300 print:border-none text-[11px]">
                          {d.activeFiltersCount} نشطة
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-slate-900 tabular-nums border-l border-slate-300">
                        <div className="flex flex-col items-center gap-0.5 text-[10.5px]">
                          <span className="text-purple-800 font-mono font-extrabold">{d.totalChlorineCylinders} أسطوانة كلور</span>
                          <span className="text-sky-800 font-mono font-extrabold">{d.activeAlumPumpsCount} طلمبة شبة تعمل</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center print:hidden tabular-nums">
                        <span className="bg-sky-50 text-sky-900 border border-sky-300 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold">
                          {d.recentLogsCount} عملية
                        </span>
                      </td>
                    </tr>
                  ))}

                  {activeStationId === 'all' && (
                    <tr className="bg-sky-50/80 font-black border-t-2 border-sky-900 print:bg-transparent print-total-row tabular-nums">
                      <td className="py-2.5 px-3 text-right text-xs text-sky-950 font-black border-l border-slate-300">
                        الإجمالي العام لكافة المحطات:
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-950 border-l border-slate-300">
                        {totalRunningPumpsAllStations} مضخة عاملة
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-xs text-sky-900 border-l border-slate-300">
                        {totalRawWaterAllStations.toLocaleString('ar-EG')} م³
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-xs text-emerald-800 border-l border-slate-300">
                        {totalFilteredWaterAllStations.toLocaleString('ar-EG')} م³
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-xs text-rose-800 border-l border-slate-300">
                        {stationDetails.reduce((sum, d) => sum + d.washWaterM3, 0).toLocaleString('ar-EG')} م³
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-xs text-indigo-800 border-l border-slate-300">
                        {stationDetails.reduce((sum, d) => sum + d.boosterWaterM3, 0).toLocaleString('ar-EG')} م³
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-700 font-mono border-l border-slate-300">-</td>
                      <td className="py-2.5 px-3 text-center text-teal-900 border-l border-slate-300">
                        {stationDetails.reduce((sum, d) => sum + d.activeFiltersCount, 0)} نشطة
                      </td>
                      <td className="py-2.5 px-3 text-center text-purple-900 font-mono text-[11px] border-l border-slate-300">
                        {totalChlorineCylindersAllStations} كلور · {totalActiveAlumPumpsAllStations} شبة
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-700 print:hidden">-</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Visual Distribution */}
      {!loading && displayedDetails.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 no-print">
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
                      <span className={`text-xs font-extrabold tabular-nums ${efficiencyColor}`}>
                        {efficiency}% نسبة الفلترة والترشيح
                      </span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                        style={{ width: `${Math.min(100, efficiency)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 mt-1.5 tabular-nums">
                      <span>
                        الفاقد والمستنفذ في الغسيل:{' '}
                        {(d.rawWaterM3 - d.filteredWaterM3 > 0
                          ? Math.round(d.rawWaterM3 - d.filteredWaterM3)
                          : 0
                        ).toLocaleString('ar-EG')}{' '}
                        م³
                      </span>
                      <span>سعة الشبكة المحتملة: {(d.pumps.length * 1500).toLocaleString('ar-EG')} م³ / يوم</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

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
                      <div
                        className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${
                          unenteredDailySheet ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/60 border-emerald-200'
                        }`}
                      >
                        <span className="text-slate-700 font-semibold">حالة السجل اليومي:</span>
                        <span className={`font-bold ${unenteredDailySheet ? 'text-rose-700' : 'text-emerald-800'}`}>
                          {unenteredDailySheet ? 'معلق ومفقود' : 'مكتمل بنجاح'}
                        </span>
                      </div>

                      <div
                        className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${
                          lowVoltage ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/60 border-emerald-200'
                        }`}
                      >
                        <span className="text-slate-700 font-semibold">الجهد الكهربائي:</span>
                        <span className={`font-bold ${lowVoltage ? 'text-rose-700' : 'text-emerald-800'}`}>
                          {lowVoltage ? 'منخفض وحرج' : 'مستقر وطبيعي'}
                        </span>
                      </div>

                      <div
                        className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${
                          criticalRatio ? 'bg-amber-50/70 border-amber-200' : 'bg-emerald-50/60 border-emerald-200'
                        }`}
                      >
                        <span className="text-slate-700 font-semibold">معدل تشغيل الطلمبات:</span>
                        <span className={`font-bold ${criticalRatio ? 'text-amber-800' : 'text-emerald-800'}`}>
                          {criticalRatio ? 'تشغيل بكامل الطاقة' : 'متوازن وتناوبي'}
                        </span>
                      </div>

                      <div
                        className={`flex items-center justify-between gap-1.5 p-2 rounded-md border ${
                          leakAlert ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/60 border-emerald-200'
                        }`}
                      >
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

      {/* Diagnostic Summary & Corporate Signatures block for printing */}
      <div className="hidden print:block printable-report-sheet text-slate-900 bg-white p-0 mt-2 font-sans text-right" dir="rtl">
        {displayedDetails.length > 0 && (
          <div className="mb-2 avoid-break">
            <h3 className="text-[12px] font-black border-b-2 border-sky-800 pb-0.5 mb-1 text-sky-950">
              ثانياً: التقييم التشخيصي وكفاءة الترشيح وسلامة عنابر الكلور لكل موقع
            </h3>
            <table className="w-full text-center border-collapse border-2 border-sky-950 text-[10.5px] tabular-nums bg-white">
              <thead className="font-black">
                <tr>
                  <th className="p-1.5 border border-slate-400 text-right">المحطة</th>
                  <th className="p-1.5 border border-slate-400">كفاءة الترشيح</th>
                  <th className="p-1.5 border border-slate-400">فاقد الغسيل (م³)</th>
                  <th className="p-1.5 border border-slate-400">السجل اليومي</th>
                  <th className="p-1.5 border border-slate-400">استقرار الجهد</th>
                  <th className="p-1.5 border border-slate-400">سلامة الكلور</th>
                </tr>
              </thead>
              <tbody>
                {displayedDetails.map((d) => {
                  const eff = d.rawWaterM3 > 0 ? Math.round((d.filteredWaterM3 / d.rawWaterM3) * 100) : 0;
                  const loss = d.rawWaterM3 - d.filteredWaterM3 > 0 ? Math.round(d.rawWaterM3 - d.filteredWaterM3) : 0;
                  const lowVolt = d.avgVoltage > 0 && d.avgVoltage < 360;
                  const hasLeak = d.leakingChlorineCylinders > 0;
                  return (
                    <tr key={`diag-${d.station.id}`}>
                      <td className="p-1.5 border border-slate-400 text-right font-extrabold text-sky-950">{d.station.name}</td>
                      <td className={`p-1.5 border border-slate-400 font-mono font-black ${eff >= 90 ? 'text-emerald-800' : eff >= 80 ? 'text-amber-800' : 'text-rose-800'}`}>{eff}%</td>
                      <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{loss.toLocaleString('ar-EG')}</td>
                      <td className={`p-1.5 border border-slate-400 font-extrabold ${d.dailySheet ? 'text-emerald-800' : 'text-rose-800'}`}>{d.dailySheet ? 'مكتمل' : 'مفقود'}</td>
                      <td className={`p-1.5 border border-slate-400 font-extrabold ${lowVolt ? 'text-rose-800' : 'text-emerald-800'}`}>{lowVolt ? 'منخفض' : 'مستقر'}</td>
                      <td className={`p-1.5 border border-slate-400 font-black ${hasLeak ? 'text-rose-800' : 'text-emerald-800'}`}>{hasLeak ? 'تنبيه تسريب' : 'آمن ١٠٠٪'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PrintReportSignatures
          preparedBy={currentUser.name}
          roles={[
            'مُعد التقرير الإداري',
            'مراجع الجودة والتشغيل',
            'مدير إدارة المحطات',
            'رئيس قطاع التشغيل والصيانة',
          ]}
        />
      </div>
      </PrintReportLayout>
    </div>
  );
}
