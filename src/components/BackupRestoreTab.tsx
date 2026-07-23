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
  Info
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
import { Station } from '../types';

interface BackupRestoreTabProps {
  selectedStationId: string;
  stations: Station[];
  currentUser: any;
  onRefreshData?: () => void;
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

export function BackupRestoreTab({ selectedStationId, stations, currentUser, onRefreshData }: BackupRestoreTabProps) {
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  
  // Import states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [backupPreview, setBackupPreview] = useState<any | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'overwrite'>('merge');
  const [showConfirmOverwrite, setShowConfirmOverwrite] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    <div className="space-y-8 animate-fadeIn text-right" dir="rtl">
      
      {/* Header Cards */}
      <div className="bg-[#0b1017] border border-border-custom/50 rounded-2xl p-6 shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-brand-cyan/10 border border-brand-cyan/25 text-brand-cyan">
              <Database className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h2 className="text-xl font-black text-text-main">النسخ الاحتياطي واسترجاع البيانات</h2>
              <p className="text-xs text-text-dim">أداة لإدارة وحفظ واستعادة كامل قاعدة بيانات محطات المياه بكافة تفاصيلها</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-900/40 p-3 rounded-xl border border-slate-800 self-start md:self-auto">
          <Info className="w-4 h-4 text-brand-cyan shrink-0" />
          <span className="text-[11px] sm:text-xs text-text-dim">
            يوصى بشدة بأخذ نسخة احتياطية بانتظام وحفظها في مكان آمن.
          </span>
        </div>
      </div>

      {error && (
        <div className="bg-red-950/40 border border-red-500/40 text-red-200 p-4 rounded-xl flex items-start gap-3 text-sm animate-shake">
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <h4 className="font-bold mb-1">خطأ في العملية</h4>
            <p>{error}</p>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 p-4 rounded-xl flex items-start gap-3 text-sm animate-pulse">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <h4 className="font-bold mb-1">تم بنجاح</h4>
            <p>{successMessage}</p>
            <button 
              onClick={() => window.location.reload()} 
              className="mt-3 px-4 py-1.5 bg-emerald-500 text-slate-950 font-black rounded-lg hover:bg-emerald-400 cursor-pointer text-xs flex items-center gap-2 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحديث الصفحة الآن
            </button>
          </div>
        </div>
      )}

      {/* Main Grid: Backup & Restore columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        
        {/* SECTION 1: EXPORT (النسخ الاحتياطي) */}
        <div className="bg-[#0b1017] border border-border-custom/50 rounded-2xl p-6 shadow-xl space-y-6 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-border-custom/40">
              <Download className="w-5 h-5 text-brand-cyan" />
              <h3 className="text-lg font-bold text-text-main">تصدير نسخة احتياطية</h3>
            </div>
            
            <p className="text-xs text-text-dim leading-relaxed">
              تتيح لك هذه الأداة استخراج كافة البيانات المخزنة في النظام وحفظها كملف واحد بصيغة <code className="text-brand-cyan bg-slate-900 px-1.5 py-0.5 rounded font-mono text-xs">JSON</code>. يشمل ذلك جميع تفاصيل الطلمبات، سجلات التشغيل، الفترات الزمنية، وجداول الورديات.
            </p>

            <div className="p-4 rounded-xl bg-slate-900/60 border border-border-custom/30 space-y-3">
              <h4 className="text-xs font-bold text-text-main flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-cyan"></span>
                محتويات ملف النسخ الاحتياطي:
              </h4>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-text-dim pr-3">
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

          <div className="pt-6 border-t border-border-custom/30 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              onClick={() => handleExportBackup('current')}
              disabled={loading}
              className="flex items-center justify-center gap-2.5 px-4 py-3.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-brand-cyan border border-brand-cyan/35 rounded-xl font-bold cursor-pointer transition-all text-xs"
            >
              <Download className="w-4 h-4" />
              المحطة الحالية فقط
            </button>

            <button
              onClick={() => handleExportBackup('all')}
              disabled={loading}
              className="flex items-center justify-center gap-2.5 px-4 py-3.5 bg-brand-cyan text-slate-950 font-black hover:bg-cyan-400 disabled:opacity-50 shadow-[0_0_20px_rgba(6,182,212,0.15)] rounded-xl cursor-pointer transition-all text-xs"
            >
              <Database className="w-4 h-4" />
              تصدير كافة المحطات والبيانات
            </button>
          </div>
        </div>

        {/* SECTION 2: IMPORT (استرجاع البيانات) */}
        <div className="bg-[#0b1017] border border-border-custom/50 rounded-2xl p-6 shadow-xl flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-border-custom/40">
              <Upload className="w-5 h-5 text-brand-amber" />
              <h3 className="text-lg font-bold text-text-main">استيراد واستعادة البيانات</h3>
            </div>

            <p className="text-xs text-text-dim leading-relaxed">
              قم برفع ملف نسخة احتياطية تم تصديره مسبقاً لاستعادة البيانات. يرجى الانتباه وتحديد خيار المعالجة المناسب أدناه لتفادي فقدان البيانات الحالية.
            </p>

            {/* Drag & Drop zone / File selector */}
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
                className="border-2 border-dashed border-border-custom/70 hover:border-brand-amber/60 bg-slate-950/40 hover:bg-slate-950/80 p-8 rounded-xl text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 group"
              >
                <div className="p-3 bg-brand-amber/10 border border-brand-amber/20 text-brand-amber rounded-2xl group-hover:scale-110 transition-transform">
                  <FileJson className="w-8 h-8" />
                </div>
                <div>
                  <p className="text-xs font-bold text-text-main">اضغط هنا واطلع على ملف النسخة الاحتياطية</p>
                  <p className="text-[10px] text-text-dim mt-1">يجب أن يكون الملف بامتداد .json وبصيغة صحيحة</p>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-950 border border-brand-amber/30 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-brand-amber/10 text-brand-amber rounded-lg">
                      <FileJson className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-text-main truncate max-w-[200px]">{selectedFile.name}</p>
                      <p className="text-[10px] text-text-dim">الحجم: {(selectedFile.size / 1024).toFixed(1)} ك.ب</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => { setSelectedFile(null); setBackupPreview(null); }}
                    className="text-[10px] bg-red-950/50 hover:bg-red-900 border border-red-500/20 text-red-200 px-2 py-1 rounded cursor-pointer"
                  >
                    إلغاء الملف
                  </button>
                </div>

                {backupPreview && (
                  <div className="text-[11px] text-text-dim space-y-1.5 bg-slate-900/60 p-3 rounded-lg border border-border-custom/20">
                    <div className="flex justify-between">
                      <span>تاريخ النسخة:</span>
                      <span className="font-bold text-text-main">
                        {new Date(backupPreview.backupDate).toLocaleString('ar-EG')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>تم التصدير بواسطة:</span>
                      <span className="font-bold text-brand-cyan">{backupPreview.exportedBy || 'مجهول'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>عدد المحطات بالملف:</span>
                      <span className="font-bold text-brand-amber">
                        {backupPreview.stations?.length || 0} محطة
                        ({backupPreview.stations?.map((s: any) => s.data.name).join('، ')})
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Option selectors for Restore Mode */}
            {selectedFile && backupPreview && (
              <div className="space-y-3 pt-2">
                <label className="text-xs font-bold text-text-main block">طريقة استعادة البيانات:</label>
                <div className="grid grid-cols-2 gap-4">
                  
                  <label className={`p-3 rounded-xl border cursor-pointer flex flex-col justify-between transition-all ${
                    restoreMode === 'merge' 
                      ? 'border-brand-amber bg-brand-amber/5 text-text-main' 
                      : 'border-border-custom/50 bg-transparent text-text-dim hover:bg-slate-900/50'
                  }`}>
                    <div className="flex items-center gap-2 mb-1">
                      <input 
                        type="radio" 
                        name="restoreMode" 
                        checked={restoreMode === 'merge'} 
                        onChange={() => setRestoreMode('merge')}
                        className="accent-brand-amber"
                      />
                      <span className="text-xs font-bold">دمج وتحديث</span>
                    </div>
                    <span className="text-[10px] text-text-dim pr-5">إضافة السجلات الجديدة وتحديث الحالية دون مسح السجلات الأخرى.</span>
                  </label>

                  <label className={`p-3 rounded-xl border cursor-pointer flex flex-col justify-between transition-all ${
                    restoreMode === 'overwrite' 
                      ? 'border-red-500 bg-red-950/10 text-text-main' 
                      : 'border-border-custom/50 bg-transparent text-text-dim hover:bg-slate-900/50'
                  }`}>
                    <div className="flex items-center gap-2 mb-1">
                      <input 
                        type="radio" 
                        name="restoreMode" 
                        checked={restoreMode === 'overwrite'} 
                        onChange={() => setRestoreMode('overwrite')}
                        className="accent-red-500"
                      />
                      <span className="text-xs font-bold text-red-400">مسح كامل واستبدال</span>
                    </div>
                    <span className="text-[10px] text-text-dim pr-5">حذف البيانات الحالية في المجموعات المستهدفة واستبدالها بالنسخة بالكامل.</span>
                  </label>

                </div>
              </div>
            )}
          </div>

          <div className="pt-6 border-t border-border-custom/30">
            <button
              onClick={() => {
                if (restoreMode === 'overwrite') {
                  setShowConfirmOverwrite(true);
                } else {
                  handleRestoreBackup();
                }
              }}
              disabled={!selectedFile || !backupPreview || loading}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3.5 bg-brand-amber hover:bg-amber-500 text-slate-950 font-black disabled:opacity-40 shadow-[0_0_20px_rgba(245,158,11,0.1)] rounded-xl cursor-pointer transition-all text-xs"
            >
              <Upload className="w-4 h-4" />
              ابدأ عملية استيراد البيانات
            </button>
          </div>
        </div>

      </div>

      {/* OVERWRITE WARNING MODAL */}
      {showConfirmOverwrite && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn no-print" dir="rtl">
          <div className="bg-[#0b1017] border border-red-500/40 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-6">
            <div className="flex items-center gap-3 text-red-400">
              <div className="p-2 rounded-xl bg-red-500/10 border border-red-500/20">
                <AlertTriangle className="w-6 h-6 animate-bounce" />
              </div>
              <h3 className="text-lg font-black">تحذير خطير ومهم للغاية!</h3>
            </div>

            <div className="space-y-3 text-xs text-text-dim leading-relaxed">
              <p>لقد اخترت وضع <strong className="text-red-400">"مسح كامل واستبدال"</strong> للبيانات الحالية.</p>
              <p className="bg-red-950/30 border border-red-500/20 text-red-200 p-3 rounded-lg font-semibold">
                هذا الإجراء سيقوم بحذف جميع البيانات الحالية في الطلمبات، الأحداث، جداول الفترات، الورديات، والمجموعات في المحطات المستهدفة بالكامل واستبدالها بما هو موجود في ملف النسخ الاحتياطي. لا يمكن التراجع عن هذا الإجراء!
              </p>
              <p>هل أنت متأكد تماماً من رغبتك في المتابعة ومسح البيانات الحالية؟</p>
            </div>

            <div className="flex gap-3">
              <button
                onClick={handleRestoreBackup}
                className="flex-1 px-4 py-3 bg-red-500 hover:bg-red-400 text-slate-950 font-black rounded-xl cursor-pointer text-xs transition-colors"
              >
                نعم، احذف واسترجع البيانات
              </button>
              <button
                onClick={() => setShowConfirmOverwrite(false)}
                className="flex-1 px-4 py-3 bg-slate-900 hover:bg-slate-800 text-text-dim border border-border-custom/50 rounded-xl cursor-pointer text-xs transition-colors"
              >
                إلغاء وتراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LOADING OVERLAY PROGRESS MODAL */}
      {loading && (
        <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fadeIn no-print" dir="rtl">
          <div className="bg-[#0b1017] border border-border-custom/50 rounded-2xl max-w-md w-full p-8 shadow-2xl text-center space-y-6">
            
            <div className="relative w-16 h-16 mx-auto">
              <Loader2 className="w-16 h-16 text-brand-cyan animate-spin" />
              <Database className="w-6 h-6 text-brand-amber absolute inset-0 m-auto animate-pulse" />
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-black text-text-main">جاري معالجة البيانات...</h3>
              <p className="text-xs text-brand-cyan font-bold">{loadingText}</p>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-[10px] text-text-dim">
                <span>نسبة الإنجاز:</span>
                <span className="font-mono font-bold text-brand-cyan">{progressPercent}%</span>
              </div>
              <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-border-custom/30">
                <div 
                  className="h-full bg-gradient-to-r from-brand-cyan to-brand-amber transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                ></div>
              </div>
            </div>

            <p className="text-[10px] text-text-dim animate-pulse">
              يرجى عدم إغلاق هذه النافذة أو مغادرة الصفحة حتى تكتمل العملية بنجاح.
            </p>
          </div>
        </div>
      )}

    </div>
  );
}
