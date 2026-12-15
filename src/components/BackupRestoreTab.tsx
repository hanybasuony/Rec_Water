import React, { useState, useRef } from 'react';
import { 
  Download, 
  Upload, 
  Database, 
  AlertTriangle, 
  CheckCircle2, 
  Loader2, 
  RefreshCw, 
  FileJson, 
  ShieldAlert,
  ArrowUpRight,
  Info,
  Printer
} from 'lucide-react';
import { 
  collection, 
  doc, 
  getDocs, 
  setDoc, 
  deleteDoc, 
  writeBatch
} from 'firebase/firestore';
import { db } from '../firebase';
import { Station, UserPermissions } from '../types';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

interface BackupRestoreTabProps {
  selectedStationId: string;
  stations: Station[];
  currentUser: any;
  onRefreshData?: () => void;
  stationName?: string;
  permissions?: UserPermissions;
  setErrorMessage?: (msg: string) => void;
  logoUrl?: string;
  isEmbedded?: boolean;
}

const SUB_COLLECTIONS = [
  { id: 'pumps', name: 'الطلمبات العكرة' },
  { id: 'events', name: 'سجل الأحداث (العكرة)' },
  { id: 'filteredPumps', name: 'الطلمبات المرشحة' },
  { id: 'filteredEvents', name: 'سجل الأحداث (المرشحة)' },
  { id: 'washPumps', name: 'طلمبات الغسيل' },
  { id: 'washEvents', name: 'سجل الأحداث (الغسيل)' },
  { id: 'boosterPumps', name: 'طلمبات البوستر' },
  { id: 'boosterInjectors', name: 'أجهزة حقن الكلور' },
  { id: 'chlorineCylinders', name: 'اسطوانات وبراميل الكلور' },
  { id: 'boosterEvents', name: 'سجل الأحداث (عنبر الكلور)' },
  { id: 'alumDosingPumps', name: 'طلمبات حقن الشبة' },
  { id: 'alumLiftingPumps', name: 'طلمبات رفع الشبة' },
  { id: 'alumRawTanks', name: 'خزانات الشبة الخام' },
  { id: 'alumSolutionTanks', name: 'خزانات محلول الشبة' },
  { id: 'alumEvents', name: 'سجل الأحداث (عنبر الشبة)' },
  { id: 'treatmentUnits', name: 'وحدات المعالجة والفلاتر' },
  { id: 'users', name: 'المستخدمين' },
  { id: 'activityLogs', name: 'سجل النشاطات' },
  { id: 'daily_sheets', name: 'المخطط اليومي للعكرة' },
  { id: 'wash_daily_sheets', name: 'المخطط اليومي للغسيل' },
  { id: 'booster_daily_sheets', name: 'المخطط اليومي للبوستر وكلور' },
  { id: 'filtered_daily_sheets', name: 'المخطط اليومي للمرشحة' },
  { id: 'monthly_shifts', name: 'جدول الورديات الشهري' }
];

export function BackupRestoreTab({
  selectedStationId,
  stations,
  currentUser,
  onRefreshData,
  stationName,
  permissions,
  setErrorMessage,
  logoUrl,
  isEmbedded = false,
}: BackupRestoreTabProps) {
  const canExportPrint = permissions?.actions.exportAndPrint ?? true;
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [collectionCounts, setCollectionCounts] = useState<Record<string, number> | null>(null);
  const [scanningCounts, setScanningCounts] = useState(false);
  
  // Import states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [backupPreview, setBackupPreview] = useState<any | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'overwrite'>('merge');
  const [showConfirmOverwrite, setShowConfirmOverwrite] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setCollectionCounts(null);
  }, [selectedStationId]);

  const scanCollectionCounts = async () => {
    setScanningCounts(true);
    try {
      const results = await Promise.all(
        SUB_COLLECTIONS.map(async (sub) => {
          try {
            const snap = await getDocs(collection(db, 'stations', selectedStationId, sub.id));
            return [sub.id, snap.size] as const;
          } catch {
            return [sub.id, 0] as const;
          }
        })
      );
      const map: Record<string, number> = {};
      results.forEach(([id, count]) => {
        map[id] = count;
      });
      setCollectionCounts(map);
      return map;
    } finally {
      setScanningCounts(false);
    }
  };

  const handlePrintInventory = async () => {
    if (!collectionCounts) {
      await scanCollectionCounts();
    }
    setTimeout(() => {
      triggerInstitutionalPrint({
        isEmbedded,
        setErrorMessage: setErrorMessage || ((msg) => setError(msg)),
        sectionTitle: 'النسخ الاحتياطي والاسترجاع',
        details: `طباعة تقرير جرد قواعد البيانات والنسخ الاحتياطي لمحطة ${stationName || selectedStationId}`,
      });
    }, 80);
  };

  const logActivity = (action: string, details: string) => {
    (window as any).logUserActivity?.(action, 'النسخ الاحتياطي والاسترجاع', details);
  };

  // Helper to fetch all documents in a collection
  const fetchCollectionDocs = async (collectionPath: string) => {
    try {
      const snap = await getDocs(collection(db, collectionPath));
      return snap.docs.map(docSnap => ({
        id: docSnap.id,
        data: docSnap.data()
      }));
    } catch (e) {
      console.error(`Error fetching from ${collectionPath}:`, e);
      return [];
    }
  };

  // EXPORT BACKUP
  const handleExportBackup = async (scope: 'all' | 'current') => {
    try {
      setLoading(true);
      setError(null);
      setSuccessMessage(null);
      setProgressPercent(5);

      const stationsToBackup = scope === 'current' 
        ? stations.filter(s => s.id === selectedStationId)
        : stations;

      if (stationsToBackup.length === 0) {
        throw new Error('لم يتم العثور على أي محطة لتصديرها.');
      }

      setLoadingText(`جاري التحضير لتصدير ${scope === 'current' ? 'المحطة الحالية' : 'جميع المحطات'}...`);

      const backupData: any = {
        backupVersion: '2.0',
        backupDate: Date.now(),
        exportedBy: currentUser?.name || currentUser?.email || 'مشرف النظام',
        scope: scope,
        stations: []
      };

      const totalSteps = stationsToBackup.length * (SUB_COLLECTIONS.length + 1);
      let completedSteps = 0;

      for (const station of stationsToBackup) {
        setLoadingText(`جاري نسخ بيانات المحطة: ${station.name}...`);
        
        const stationBackup: any = {
          id: station.id,
          data: {
            name: station.name,
            operator: station.operator || '',
            createdAt: station.createdAt || Date.now()
          },
          subcollections: {}
        };

        completedSteps++;
        setProgressPercent(Math.min(95, Math.round((completedSteps / totalSteps) * 100)));

        // Backup each subcollection
        for (const sub of SUB_COLLECTIONS) {
          setLoadingText(`جاري نسخ [${sub.name}] لـ ${station.name}...`);
          const path = `stations/${station.id}/${sub.id}`;
          const docs = await fetchCollectionDocs(path);
          stationBackup.subcollections[sub.id] = docs;

          completedSteps++;
          setProgressPercent(Math.min(95, Math.round((completedSteps / totalSteps) * 100)));
        }

        backupData.stations.push(stationBackup);
      }

      setProgressPercent(100);
      setLoadingText('جاري إنشاء ملف النسخة الاحتياطية وتنزيله...');

      // Trigger file download
      const jsonString = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStr = new Date().toISOString().split('T')[0];
      
      link.href = url;
      link.download = `water_station_backup_${scope === 'current' ? selectedStationId : 'all'}_${dateStr}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const scopeText = scope === 'current' ? `المحطة الحالية (${stationsToBackup[0]?.name})` : 'كامل قاعدة البيانات لجميع المحطات';
      logActivity('export', `تم تصدير نسخة احتياطية لـ ${scopeText} بنجاح.`);
      
      setSuccessMessage(`تم تصدير ملف النسخة الاحتياطية بنجاح!`);
    } catch (e: any) {
      console.error(e);
      setError(`حدث خطأ أثناء تصدير النسخة الاحتياطية: ${e.message || e}`);
    } finally {
      setLoading(false);
    }
  };

  // HANDLE FILE SELECT
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setSuccessMessage(null);
    setBackupPreview(null);
    
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (!parsed.backupVersion || !parsed.stations || !Array.isArray(parsed.stations)) {
          throw new Error('صيغة ملف النسخة الاحتياطية غير صالحة. يجب أن يحتوي على إصدار وقائمة المحطات.');
        }
        setBackupPreview(parsed);
      } catch (err: any) {
        setError(`فشل قراءة ملف النسخة الاحتياطية: ${err.message || 'الملف ليس بتنسيق JSON صحيح'}`);
        setSelectedFile(null);
      }
    };
    reader.readAsText(file);
  };

  // RESTORE BACKUP EXECUTION
  const handleRestoreBackup = async () => {
    if (!backupPreview) return;
    
    try {
      setLoading(true);
      setError(null);
      setSuccessMessage(null);
      setShowConfirmOverwrite(false);
      setProgressPercent(5);

      const importedStations = backupPreview.stations;
      setLoadingText('جاري بدء عملية استعادة قاعدة البيانات...');

      // Calculate total operations for progress
      // Overwrite needs delete operations first, but we can simplify progress estimation
      const totalOps = importedStations.length * (SUB_COLLECTIONS.length + 1);
      let doneOps = 0;

      for (const station of importedStations) {
        setLoadingText(`جاري استعادة المحطة: ${station.data.name}...`);

        // 1. Write Station Document
        await setDoc(doc(db, 'stations', station.id), {
          id: station.id,
          name: station.data.name,
          operator: station.data.operator || '',
          createdAt: station.data.createdAt || Date.now()
        }, { merge: true });

        doneOps++;
        setProgressPercent(Math.min(98, Math.round((doneOps / totalOps) * 100)));

        // 2. Process each subcollection
        for (const sub of SUB_COLLECTIONS) {
          const path = `stations/${station.id}/${sub.id}`;
          const backupDocs = station.subcollections[sub.id] || [];

          setLoadingText(`جاري استعادة [${sub.name}] لـ ${station.data.name}...`);

          // If mode is OVERWRITE, delete existing docs in this subcollection first
          if (restoreMode === 'overwrite') {
            const existingSnap = await getDocs(collection(db, path));
            if (!existingSnap.empty) {
              // Delete in batches or individually if small
              for (const existingDoc of existingSnap.docs) {
                await deleteDoc(doc(db, path, existingDoc.id));
              }
            }
          }

          // Write backup docs
          if (backupDocs.length > 0) {
            // Write each doc
            for (const docItem of backupDocs) {
              await setDoc(doc(db, path, docItem.id), docItem.data, { merge: restoreMode === 'merge' });
            }
          }

          doneOps++;
          setProgressPercent(Math.min(98, Math.round((doneOps / totalOps) * 100)));
        }
      }

      setProgressPercent(100);
      setLoadingText('جاري الانتهاء وتحديث البيانات...');

      logActivity('import', `تم استيراد نسخة احتياطية بنجاح باستخدام وضع: ${restoreMode === 'overwrite' ? 'مسح واستبدال' : 'دمج وتحديث'}`);
      
      setSuccessMessage('تم استرجاع البيانات بنجاح تام! يرجى إعادة تحميل الصفحة لتطبيق التغييرات.');
      
      if (onRefreshData) {
        onRefreshData();
      }

      // Reset file input
      setSelectedFile(null);
      setBackupPreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

    } catch (e: any) {
      console.error(e);
      setError(`حدث خطأ أثناء استعادة البيانات: ${e.message || e}`);
    } finally {
      setLoading(false);
    }
  };

  const triggerFileSelect = () => {
    fileInputRef.current?.click();
  };

  return (
    <div className="space-y-3 text-right" dir="rtl">
      
      {/* Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">النسخ الاحتياطي واسترجاع البيانات</h2>
            <p className="text-[11px] text-slate-500">أداة لإدارة وحفظ واستعادة كامل قاعدة بيانات محطات المياه بكافة تفاصيلها</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <div className="flex items-center gap-2 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200">
            <Info className="w-4 h-4 text-sky-700 shrink-0" />
            <span className="text-[11px] text-slate-600 font-medium">
              يوصى بأخذ نسخة احتياطية بانتظام وحفظها في مكان آمن.
            </span>
          </div>

          {canExportPrint && (
            <button
              type="button"
              onClick={handlePrintInventory}
              disabled={scanningCounts || loading}
              className="bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {scanningCounts ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              {scanningCounts ? 'جاري الجرد...' : 'طباعة تقرير الجرد'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-xl flex items-start gap-2.5 text-xs no-print">
          <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold mb-0.5">خطأ في العملية</h4>
            <p>{error}</p>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-xl flex items-start gap-2.5 text-xs no-print">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div className="flex-1">
            <h4 className="font-bold mb-0.5">تم بنجاح</h4>
            <p>{successMessage}</p>
            <button 
              onClick={() => window.location.reload()} 
              className="mt-2 px-3 py-1.5 bg-emerald-600 text-white font-bold rounded-lg hover:bg-emerald-700 cursor-pointer text-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحديث الصفحة الآن
            </button>
          </div>
        </div>
      )}

      {/* Main Grid: Backup & Restore columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 no-print">
        
        {/* SECTION 1: EXPORT */}
        <div className="bg-gradient-to-b from-sky-50/75 via-white to-white border border-sky-200 border-t-[3px] border-t-sky-600 rounded-xl p-4 shadow-2xs space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-sky-200/70">
              <span className="p-1.5 bg-sky-600 text-white rounded-lg shadow-2xs">
                <Download className="w-3.5 h-3.5" />
              </span>
              <h3 className="text-sm font-extrabold text-slate-900">تصدير نسخة احتياطية</h3>
            </div>
            
            <p className="text-xs text-slate-600 leading-relaxed">
              تتيح لك هذه الأداة استخراج كافة البيانات المخزنة في النظام وحفظها كملف واحد بصيغة <code className="text-sky-800 bg-white border border-sky-200 px-1.5 py-0.5 rounded font-mono text-[11px]">JSON</code>. يشمل ذلك جميع تفاصيل الطلمبات، سجلات التشغيل، الفترات الزمنية، وجداول الورديات.
            </p>

            <div className="p-3 rounded-lg bg-white border border-sky-200/80 space-y-2">
              <h4 className="text-xs font-bold text-slate-800">
                محتويات ملف النسخ الاحتياطي:
              </h4>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600">
                <div>• أسماء وبيانات المحطات</div>
                <div>• طلمبات المياه (العكرة والفلترة والغسيل)</div>
                <div>• سجلات الأحداث والتشغيل بالكامل</div>
                <div>• أجهزة ومعدات حقن الكلور</div>
                <div>• جداول الورديات والمناوبات</div>
                <div>• فلاتر الرمل والزلط والمروبات</div>
                <div>• قوائم المستخدمين والصلاحيات</div>
                <div>• سجل النشاطات التاريخي</div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-sky-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              onClick={() => handleExportBackup('current')}
              disabled={loading}
              className="flex items-center justify-center gap-2 px-3 py-2 bg-white hover:bg-sky-50 disabled:opacity-50 text-sky-800 border border-sky-300 rounded-lg font-bold cursor-pointer transition-colors text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              المحطة الحالية فقط
            </button>

            <button
              onClick={() => handleExportBackup('all')}
              disabled={loading}
              className="flex items-center justify-center gap-2 px-3 py-2 bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer transition-colors text-xs"
            >
              <Database className="w-3.5 h-3.5" />
              تصدير كافة المحطات والبيانات
            </button>
          </div>
        </div>

        {/* SECTION 2: IMPORT */}
        <div className="bg-gradient-to-b from-amber-50/75 via-white to-white border border-amber-200 border-t-[3px] border-t-amber-500 rounded-xl p-4 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-amber-200/70">
              <span className="p-1.5 bg-amber-500 text-white rounded-lg shadow-2xs">
                <Upload className="w-3.5 h-3.5" />
              </span>
              <h3 className="text-sm font-extrabold text-slate-900">استيراد واستعادة البيانات</h3>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              قم برفع ملف نسخة احتياطية تم تصديره مسبقاً لاستعادة البيانات. يرجى الانتباه وتحديد خيار المعالجة المناسب أدناه لتفادي فقدان البيانات الحالية.
            </p>

            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleFileChange} 
              accept=".json"
              className="hidden" 
            />

            {!selectedFile ? (
              <div 
                onClick={triggerFileSelect}
                className="border-2 border-dashed border-amber-300 hover:border-amber-500 bg-white hover:bg-amber-50/50 p-6 rounded-xl text-center cursor-pointer transition-colors flex flex-col items-center justify-center gap-2 group"
              >
                <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-700 rounded-xl group-hover:scale-105 transition-transform">
                  <FileJson className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">اضغط هنا لاختيار ملف النسخة الاحتياطية</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">يجب أن يكون الملف بامتداد .json وبصيغة صحيحة</p>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-white border border-amber-300 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 bg-amber-50 border border-amber-200 text-amber-700 rounded-lg">
                      <FileJson className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 truncate max-w-[200px]">{selectedFile.name}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">الحجم: {(selectedFile.size / 1024).toFixed(1)} ك.ب</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => { setSelectedFile(null); setBackupPreview(null); }}
                    className="text-[11px] bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 px-2.5 py-1 rounded-md cursor-pointer font-bold"
                  >
                    إلغاء الملف
                  </button>
                </div>

                {backupPreview && (
                  <div className="text-[11px] text-slate-600 space-y-1 bg-white p-2.5 rounded-lg border border-slate-200">
                    <div className="flex justify-between gap-2">
                      <span>تاريخ النسخة:</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {new Date(backupPreview.backupDate).toLocaleString('ar-EG')}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>تم التصدير بواسطة:</span>
                      <span className="font-bold text-sky-800">{backupPreview.exportedBy || 'مجهول'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>عدد المحطات بالملف:</span>
                      <span className="font-bold text-amber-800 text-left tabular-nums">
                        {backupPreview.stations?.length || 0} محطة
                        ({backupPreview.stations?.map((s: any) => s.data.name).join('، ')})
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {selectedFile && backupPreview && (
              <div className="space-y-2 pt-1">
                <label className="text-xs font-bold text-slate-800 block">طريقة استعادة البيانات:</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className={`p-2.5 rounded-lg border cursor-pointer flex flex-col justify-between transition-colors ${
                    restoreMode === 'merge' 
                      ? 'border-amber-500 bg-amber-50 text-slate-900' 
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}>
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <input 
                        type="radio" 
                        name="restoreMode" 
                        checked={restoreMode === 'merge'} 
                        onChange={() => setRestoreMode('merge')}
                        className="accent-amber-600"
                      />
                      <span className="text-xs font-bold">دمج وتحديث</span>
                    </div>
                    <span className="text-[10px] text-slate-500 pr-4">إضافة السجلات الجديدة وتحديث الحالية دون مسح السجلات الأخرى.</span>
                  </label>

                  <label className={`p-2.5 rounded-lg border cursor-pointer flex flex-col justify-between transition-colors ${
                    restoreMode === 'overwrite' 
                      ? 'border-red-500 bg-red-50 text-slate-900' 
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}>
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <input 
                        type="radio" 
                        name="restoreMode" 
                        checked={restoreMode === 'overwrite'} 
                        onChange={() => setRestoreMode('overwrite')}
                        className="accent-red-600"
                      />
                      <span className="text-xs font-bold text-red-700">مسح كامل واستبدال</span>
                    </div>
                    <span className="text-[10px] text-slate-500 pr-4">حذف البيانات الحالية في المجموعات المستهدفة واستبدالها بالنسخة بالكامل.</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200">
            <button
              onClick={() => {
                if (restoreMode === 'overwrite') {
                  setShowConfirmOverwrite(true);
                } else {
                  handleRestoreBackup();
                }
              }}
              disabled={!selectedFile || !backupPreview || loading}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-40 rounded-lg cursor-pointer transition-colors text-xs"
            >
              <Upload className="w-3.5 h-3.5" />
              ابدأ عملية استيراد البيانات
            </button>
          </div>
        </div>

      </div>

      {/* OVERWRITE WARNING MODAL */}
      {showConfirmOverwrite && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 z-50 no-print" dir="rtl">
          <div className="bg-white border border-red-200 rounded-xl max-w-md w-full p-5 shadow-xl space-y-4 text-slate-900">
            <div className="flex items-center gap-2.5 text-red-700">
              <div className="p-2 rounded-lg bg-red-50 border border-red-200">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-extrabold">تحذير خطير ومهم للغاية!</h3>
            </div>

            <div className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
              <p>لقد اخترت وضع <strong className="text-red-700">"مسح كامل واستبدال"</strong> للبيانات الحالية.</p>
              <p className="bg-red-50 border border-red-200 text-red-800 p-2.5 rounded-lg font-semibold">
                هذا الإجراء سيقوم بحذف جميع البيانات الحالية في الطلمبات، الأحداث، جداول الفترات، الورديات، والمجموعات في المحطات المستهدفة بالكامل واستبدالها بما هو موجود في ملف النسخ الاحتياطي. لا يمكن التراجع عن هذا الإجراء!
              </p>
              <p>هل أنت متأكد تماماً من رغبتك في المتابعة ومسح البيانات الحالية؟</p>
            </div>

            <div className="flex gap-2">
              <button
                onClick={handleRestoreBackup}
                className="flex-1 px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg cursor-pointer text-xs transition-colors"
              >
                نعم، احذف واسترجع البيانات
              </button>
              <button
                onClick={() => setShowConfirmOverwrite(false)}
                className="flex-1 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg cursor-pointer text-xs font-bold transition-colors"
              >
                إلغاء وتراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LOADING OVERLAY PROGRESS MODAL */}
      {loading && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 z-50 no-print" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl text-center space-y-4 text-slate-900">
            
            <div className="relative w-12 h-12 mx-auto">
              <Loader2 className="w-12 h-12 text-sky-700 animate-spin" />
              <Database className="w-5 h-5 text-amber-600 absolute inset-0 m-auto" />
            </div>

            <div className="space-y-1">
              <h3 className="text-sm font-extrabold text-slate-900">جاري معالجة البيانات...</h3>
              <p className="text-xs text-sky-700 font-bold">{loadingText}</p>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>نسبة الإنجاز:</span>
                <span className="font-mono font-bold text-sky-700 tabular-nums">{progressPercent}%</span>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                <div 
                  className="h-full bg-sky-700 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                ></div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              يرجى عدم إغلاق هذه النافذة أو مغادرة الصفحة حتى تكتمل العملية بنجاح.
            </p>
          </div>
        </div>
      )}

      {/* Printable Database Inventory & Backup Audit Report */}
      <div id="printableBackupReport" className="hidden print:block printable-report-sheet bg-white text-slate-900 p-0" dir="rtl">
        <PrintReportLayout
          docCode="WOLS-BKP-01"
          title="تقرير جرد قواعد البيانات وحالة النسخ الاحتياطي للمحطة"
          subtitle="إحصاء حي للمجموعات الفرعية الـ ٢٣ وحجم السجلات السحابية المعتمدة"
          stationName={stationName || stations.find(s => s.id === selectedStationId)?.name || selectedStationId}
          preparedBy={currentUser?.name || 'مسؤول النظام'}
          logoUrl={logoUrl}
          classification="وثيقة أرشفة وسلامة البيانات"
        >
          <div className="border-2 border-sky-950 border-t-[3px] border-t-teal-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-3 print-grid-cols-3 text-center tabular-nums mb-2 bg-white">
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">عدد مجموعات البيانات</span>
              <span className="text-[13px] font-black text-sky-900">{SUB_COLLECTIONS.length} مجموعة</span>
            </div>
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">إجمالي السجلات المرصودة</span>
              <span className="text-[13px] font-black text-emerald-800">
                {collectionCounts
                  ? (Object.values(collectionCounts) as number[]).reduce((acc, v) => acc + v, 0).toLocaleString('ar-EG')
                  : '—'}{' '}
                سجل
              </span>
            </div>
            <div className="p-1.5">
              <span className="text-[10px] text-sky-950 font-black block">إجمالي المحطات بالمنظومة</span>
              <span className="text-[13px] font-black text-indigo-800">{stations.length} محطة</span>
            </div>
          </div>

          <div className="mb-2">
            <h3 className="text-[12px] font-black text-teal-950 border-b-2 border-teal-800 pb-0.5 mb-1">
              أولاً: جرد المجموعات الفرعية والسجلات السحابية ({SUB_COLLECTIONS.length} مجموعة)
            </h3>
            {(() => {
              const splitIdx = Math.ceil(SUB_COLLECTIONS.length / 2);
              const halves = [
                { items: SUB_COLLECTIONS.slice(0, splitIdx), offset: 0 },
                { items: SUB_COLLECTIONS.slice(splitIdx), offset: splitIdx },
              ];
              return (
                <div className="grid grid-cols-2 print-grid-cols-2 gap-2 items-start">
                  {halves.map((half, halfIdx) => (
                    <table key={`bkp-half-${halfIdx}`} className="w-full text-center border-collapse border-2 border-sky-950 text-[10px] tabular-nums bg-white">
                      <thead>
                        <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                          <th className="p-1 border border-slate-400 w-7">#</th>
                          <th className="p-1 border border-slate-400 text-right">اسم المجموعة التشغيلية</th>
                          <th className="p-1 border border-slate-400">المعرف الفني</th>
                          <th className="p-1 border border-slate-400 w-16">السجلات</th>
                          <th className="p-1 border border-slate-400">حالة الأرشفة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {half.items.map((sub, i) => {
                          const idx = half.offset + i;
                          const count = collectionCounts ? collectionCounts[sub.id] ?? 0 : null;
                          return (
                            <tr key={`bkp-row-${sub.id}`}>
                              <td className="p-1 border border-slate-400 font-mono font-bold text-slate-700">{idx + 1}</td>
                              <td className="p-1 border border-slate-400 text-right font-extrabold text-slate-950">{sub.name}</td>
                              <td className="p-1 border border-slate-400 font-mono font-bold text-indigo-900" dir="ltr">{sub.id}</td>
                              <td className={`p-1 border border-slate-400 font-mono font-extrabold ${count !== null && count > 0 ? 'text-sky-900' : 'text-slate-600'}`}>
                                {count !== null ? count.toLocaleString('ar-EG') : '—'}
                              </td>
                              <td className={`p-1 border border-slate-400 font-extrabold ${count === null ? 'text-amber-800' : count > 0 ? 'text-emerald-800' : 'text-slate-600'}`}>
                                {count === null ? 'غير ممسوح' : count > 0 ? 'مفعلة وبها بيانات' : 'فارغة حالياً'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ))}
                </div>
              );
            })()}
          </div>

          {backupPreview && (
            <div className="border-2 border-sky-950 border-t-[3px] border-t-indigo-700 p-1.5 bg-white text-[10px] mb-2 avoid-break">
              <h4 className="font-black text-[11.5px] text-indigo-950 border-b border-slate-400 pb-0.5 mb-1">بيانات ملف النسخة الاحتياطية المحمل للفحص:</h4>
              <p className="text-slate-800 font-semibold">
                تاريخ التصدير: <strong className="font-mono text-sky-900">{new Date(backupPreview.backupDate).toLocaleString('ar-EG')}</strong> |
                المُصدّر: <strong className="text-emerald-900">{backupPreview.exportedBy || 'مجهول'}</strong> |
                عدد المحطات بالملف: <strong className="font-mono text-indigo-900">{backupPreview.stations?.length || 0}</strong>
              </p>
            </div>
          )}

          <PrintReportSignatures
            preparedBy={currentUser?.name}
            roles={[
              'مسؤول قواعد البيانات',
              'مدير المحطة',
              'مهندس تكنولوجيا المعلومات',
              'اعتماد مدير عام التشغيل',
            ]}
          />
        </PrintReportLayout>
      </div>
    </div>
  );
}
