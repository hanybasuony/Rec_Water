import React, { useState, useEffect } from 'react';
import { 
  Activity, 
  Trash2, 
  Search, 
  Clock, 
  User, 
  Shield, 
  Check, 
  Filter, 
  LogIn, 
  LogOut, 
  Settings, 
  Database,
  Calendar,
  Layers,
  Droplet,
  Info,
  Printer
} from 'lucide-react';
import { 
  collection, 
  onSnapshot, 
  query, 
  orderBy, 
  limit, 
  deleteDoc, 
  doc, 
  getDocs 
} from 'firebase/firestore';
import { db } from '../firebase';
import { AppUser, UserPermissions } from '../types';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

interface ActivityLog {
  id: string;
  userId: string;
  username: string;
  name: string;
  role: 'admin' | 'operator';
  stationId: string;
  stationName: string;
  action: 'login' | 'logout' | 'create' | 'update' | 'delete' | 'edit' | 'print' | 'export' | 'import';
  target: string;
  details: string;
  timestamp: number;
}

interface LogsTabProps {
  selectedStationId: string;
  currentUser: AppUser;
  setErrorMessage: (msg: string) => void;
  permissions?: UserPermissions;
  stationName?: string;
  logoUrl?: string;
  isEmbedded?: boolean;
}

export function LogsTab({ 
  selectedStationId, 
  currentUser, 
  setErrorMessage,
  permissions,
  stationName,
  logoUrl,
  isEmbedded = false,
}: LogsTabProps) {
  const canDeleteLogs = permissions ? permissions.actions.deleteLogs : currentUser.role === 'admin';
  const canExportPrint = permissions?.actions.exportAndPrint ?? true;
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [showClearConfirm, setShowClearConfirm] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string>('');

  useEffect(() => {
    setLoading(true);
    setErrorMessage('');

    const logsRef = collection(db, 'stations', selectedStationId, 'activityLogs');
    const q = query(logsRef, orderBy('timestamp', 'desc'), limit(150));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedLogs: ActivityLog[] = [];
      snapshot.forEach((d) => {
        fetchedLogs.push({ id: d.id, ...d.data() } as ActivityLog);
      });
      setLogs(fetchedLogs);
      setLoading(false);
    }, (err: any) => {
      console.error("Error listening to activity logs:", err);
      setErrorMessage(`حدث خطأ أثناء تحميل سجل النشاطات: ${err.message || err}`);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [selectedStationId, setErrorMessage]);

  const handleClearLogs = async () => {
    if (!canDeleteLogs) {
      setErrorMessage('عذراً، غير مصرح لك بحذف أو تفريغ سجل النشاطات.');
      return;
    }

    try {
      setErrorMessage('');
      const logsRef = collection(db, 'stations', selectedStationId, 'activityLogs');
      const snapshot = await getDocs(logsRef);
      
      const promises = snapshot.docs.map(d => deleteDoc(doc(db, 'stations', selectedStationId, 'activityLogs', d.id)));
      await Promise.all(promises);
      
      setShowClearConfirm(false);
      setSuccessMessage('تم مسح سجل النشاطات بالكامل بنجاح!');
      setTimeout(() => setSuccessMessage(''), 3000);

      if ((window as any).logUserActivity) {
        (window as any).logUserActivity('delete', 'سجل النشاطات', 'قام مدير المحطة بتفريغ ومسح سجل النشاطات والعمليات');
      }
    } catch (err: any) {
      console.error("Error clearing logs:", err);
      setErrorMessage(`حدث خطأ أثناء مسح السجل: ${err.message || err}`);
    }
  };

  const getActionBadgeColor = (action: string) => {
    switch (action) {
      case 'login':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'logout':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'create':
        return 'bg-sky-50 text-sky-700 border-sky-200';
      case 'delete':
        return 'bg-red-50 text-red-700 border-red-200';
      case 'update':
      case 'edit':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      default:
        return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  };

  const getActionIcon = (action: string) => {
    switch (action) {
      case 'login':
        return <LogIn className="w-3.5 h-3.5 text-emerald-700" />;
      case 'logout':
        return <LogOut className="w-3.5 h-3.5 text-rose-700" />;
      case 'create':
        return <Activity className="w-3.5 h-3.5 text-sky-700" />;
      case 'delete':
        return <Trash2 className="w-3.5 h-3.5 text-red-700" />;
      case 'update':
      case 'edit':
        return <Settings className="w-3.5 h-3.5 text-amber-700" />;
      default:
        return <Info className="w-3.5 h-3.5 text-slate-600" />;
    }
  };

  const filteredLogs = logs.filter(log => {
    const queryLower = searchQuery.toLowerCase();
    const matchesSearch = 
      !queryLower ||
      log.name.toLowerCase().includes(queryLower) ||
      log.username.toLowerCase().includes(queryLower) ||
      log.details.toLowerCase().includes(queryLower) ||
      log.target.toLowerCase().includes(queryLower);

    if (actionFilter === 'all') return matchesSearch;
    if (actionFilter === 'auth') return matchesSearch && (log.action === 'login' || log.action === 'logout');
    if (actionFilter === 'edits') return matchesSearch && (log.action === 'edit' || log.action === 'update');
    if (actionFilter === 'creations') return matchesSearch && (log.action === 'create');
    if (actionFilter === 'deletions') return matchesSearch && (log.action === 'delete');

    return matchesSearch;
  });

  const totalEdits = logs.filter(l => l.action === 'edit' || l.action === 'update').length;
  const totalLogins = logs.filter(l => l.action === 'login').length;
  const totalDeletions = logs.filter(l => l.action === 'delete').length;

  return (
    <div className="space-y-3" dir="rtl">
      {successMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 rounded-xl flex items-center gap-2 text-xs font-bold no-print">
          <Check className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Audit Stats Dashboard Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-2 border-t-sky-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">إجمالي عمليات السجل</span>
            <span className="text-xl font-extrabold text-sky-900 mt-0.5 block tabular-nums">{logs.length}</span>
            <span className="text-[10px] text-slate-500 block">آخر ١٥٠ عملية مسجلة</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Database className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-amber-50/85 via-white to-white border border-amber-200 border-t-2 border-t-amber-500 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">عمليات تعديل البيانات</span>
            <span className="text-xl font-extrabold text-amber-800 mt-0.5 block tabular-nums">{totalEdits}</span>
            <span className="text-[10px] text-slate-500 block">سجل تحرير الحقول والجداول</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Settings className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-2 border-t-emerald-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">عمليات الدخول بالنظام</span>
            <span className="text-xl font-extrabold text-emerald-800 mt-0.5 block tabular-nums">{totalLogins}</span>
            <span className="text-[10px] text-slate-500 block">تسجيلات الولوج المصرحة</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <LogIn className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-rose-50/85 via-white to-white border border-rose-200 border-t-2 border-t-rose-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">عمليات الحذف</span>
            <span className="text-xl font-extrabold text-rose-800 mt-0.5 block tabular-nums">{totalDeletions}</span>
            <span className="text-[10px] text-slate-500 block">البيانات والحسابات المستبعدة</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Trash2 className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Control Bar: Filters, Search and Clear logs */}
      <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-2xs flex flex-col md:flex-row gap-3 items-center justify-between no-print">
        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg w-full md:w-auto">
          {[
            { id: 'all', label: 'الكل', icon: <Database className="w-3.5 h-3.5" /> },
            { id: 'auth', label: 'دخول/خروج', icon: <LogIn className="w-3.5 h-3.5" /> },
            { id: 'edits', label: 'التعديلات', icon: <Settings className="w-3.5 h-3.5" /> },
            { id: 'creations', label: 'الإضافات', icon: <Activity className="w-3.5 h-3.5" /> },
            { id: 'deletions', label: 'المحذوفات', icon: <Trash2 className="w-3.5 h-3.5" /> },
          ].map((filter) => (
            <button
              key={filter.id}
              onClick={() => setActionFilter(filter.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                actionFilter === filter.id
                  ? 'bg-white text-sky-800 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {filter.icon}
              <span>{filter.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto md:max-w-md flex-1 justify-end">
          <div className="relative w-full">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="البحث في السجل..."
              className="w-full bg-slate-50 border border-slate-300 text-slate-900 pr-9 pl-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 focus:bg-white"
            />
          </div>

          {canExportPrint && (
            <button
              type="button"
              onClick={() =>
                triggerInstitutionalPrint({
                  isEmbedded,
                  setErrorMessage,
                  sectionTitle: 'سجل النشاطات',
                  details: `طباعة سجل المراقبة والنشاطات الرقمية (${filteredLogs.length} سجل)`,
                })
              }
              className="bg-sky-700 hover:bg-sky-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة سجل المراقبة
            </button>
          )}

          {canDeleteLogs && (
            <button
              onClick={() => setShowClearConfirm(true)}
              className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              تفريغ السجل
            </button>
          )}
        </div>
      </div>

      {/* Main Logs Table */}
      <div className="bg-white border-2 border-sky-900/70 rounded-xl shadow-2xs overflow-hidden no-print">
        {loading ? (
          <div className="p-10 text-center text-slate-500 flex flex-col items-center justify-center gap-2.5">
            <span className="w-6 h-6 rounded-full border-2 border-sky-700 border-t-transparent animate-spin"></span>
            <span className="text-xs font-bold">جاري تحميل سجل العمليات والمراقبة الرقمية...</span>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-slate-500 flex flex-col items-center justify-center gap-2">
            <Info className="w-6 h-6 text-slate-400" />
            <span className="text-xs font-bold">لا توجد عمليات مسجلة مطابقة للفلاتر المحددة حالياً.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-sky-100/80 border-b-2 border-sky-800 text-sky-950 font-black">
                  <th className="py-2.5 px-3 w-12 text-center border-l border-slate-300">النوع</th>
                  <th className="py-2.5 px-3 w-36 border-l border-slate-300">المستخدم</th>
                  <th className="py-2.5 px-3 w-24 border-l border-slate-300">المستوى</th>
                  <th className="py-2.5 px-3 w-36 border-l border-slate-300">التبويب المستهدف</th>
                  <th className="py-2.5 px-3 border-l border-slate-300">تفاصيل التعديل والحدث</th>
                  <th className="py-2.5 px-3 w-32">الوقت والتاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2 px-3 text-center border-l border-slate-200">
                      <div className="flex items-center justify-center">
                        <div className={`w-7 h-7 rounded-md flex items-center justify-center border ${getActionBadgeColor(log.action)}`}>
                          {getActionIcon(log.action)}
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-3 font-bold text-slate-900 border-l border-slate-200">
                      <div className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <div className="flex flex-col">
                          <span className="text-xs font-extrabold text-slate-950">{log.name}</span>
                          <span className="text-[10.5px] text-slate-600 font-mono">{log.username}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-3 border-l border-slate-200">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap ${
                        log.role === 'admin' 
                          ? 'bg-amber-50 text-amber-800 border-amber-200' 
                          : 'bg-sky-50 text-sky-800 border-sky-200'
                      }`}>
                        {log.role === 'admin' ? 'مدير' : 'مناوب'}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-bold text-slate-800 border-l border-slate-200">
                      <span className="bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 text-[11px] whitespace-nowrap">
                        {log.target}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-800 font-medium leading-relaxed max-w-sm border-l border-slate-200">
                      <p className="line-clamp-2" title={log.details}>
                        {log.details}
                      </p>
                    </td>
                    <td className="py-2 px-3 text-slate-700 font-mono font-semibold whitespace-nowrap tabular-nums">
                      <div className="flex items-center gap-1 text-[11px]">
                        <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                        <span>
                          {new Date(log.timestamp).toLocaleDateString('ar-EG', {
                            month: '2-digit',
                            day: '2-digit'
                          })}
                        </span>
                        <span className="text-slate-500">·</span>
                        <span>
                          {new Date(log.timestamp).toLocaleTimeString('ar-EG', {
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Modal for Clearing Logs */}
      {showClearConfirm && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 z-50 no-print">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 shadow-xl relative text-slate-900">
            <h3 className="text-base font-extrabold text-rose-700 flex items-center gap-2 mb-2.5">
              <Trash2 className="w-4 h-4 text-rose-600" />
              تأكيد إفراغ سجل النشاطات بالكامل؟
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed mb-5">
              تحذير: سيؤدي هذا الإجراء إلى مسح وتصفير كافة سجلات النشاطات، الدخول، الخروج وتعديلات المستخدمين السابقة لمحطة 
              <span className="text-sky-800 font-bold mx-1">({currentUser.stationName})</span> بشكل نهائي وغير قابل للاسترجاع. هل أنت متأكد من المتابعة؟
            </p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="bg-white border border-slate-300 hover:bg-slate-50 px-3.5 py-2 rounded-lg text-xs font-bold text-slate-700 cursor-pointer"
              >
                إلغاء الأمر
              </button>
              <button
                onClick={handleClearLogs}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold px-4 py-2 rounded-lg text-xs cursor-pointer flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                تأكيد المسح النهائي
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Institutional Activity & Audit Log Report */}
      <div id="printableLogsReport" className="hidden print:block printable-report-sheet bg-white text-slate-900 p-0" dir="rtl">
        <PrintReportLayout
          docCode="WOLS-LOG-01"
          title="تقرير سجل النشاطات والمراقبة الرقمية للمحطة"
          subtitle="توثيق عمليات الدخول والخروج والتشغيل والتعديل والحذف على مستوى المنظومة"
          stationName={stationName || currentUser.stationName}
          preparedBy={currentUser.name}
          logoUrl={logoUrl}
          classification="وثيقة تدقيق ومراقبة تشغيلية"
        >
          <div className="border-2 border-sky-950 border-t-[3px] border-t-sky-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-4 print-grid-cols-4 text-center tabular-nums mb-4 bg-white">
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">السجلات المطابقة للطباعة</span>
              <span className="text-sm font-black text-sky-900">{filteredLogs.length}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">عمليات التعديل والتحديث</span>
              <span className="text-sm font-black text-indigo-800">{totalEdits}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">تسجيلات الدخول</span>
              <span className="text-sm font-black text-emerald-800">{totalLogins}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">عمليات الحذف المسجلة</span>
              <span className="text-sm font-black text-rose-800">{totalDeletions}</span>
            </div>
          </div>

          <div className="mb-4">
            <h3 className="text-[13px] font-black text-sky-950 border-b-2 border-sky-800 pb-1 mb-2">
              أولاً: سجل الأحداث والعمليات الرقمية ({filteredLogs.length} سجل)
            </h3>
            <table className="w-full text-right border-collapse border-2 border-sky-950 text-[10px] tabular-nums bg-white">
              <thead>
                <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                  <th className="p-1.5 border border-slate-400 text-center w-8">#</th>
                  <th className="p-1.5 border border-slate-400 text-center w-16">الإجراء</th>
                  <th className="p-1.5 border border-slate-400 w-28">المستخدم</th>
                  <th className="p-1.5 border border-slate-400 text-center w-16">المستوى</th>
                  <th className="p-1.5 border border-slate-400 w-28">التبويب المستهدف</th>
                  <th className="p-1.5 border border-slate-400">تفاصيل العملية والحدث</th>
                  <th className="p-1.5 border border-slate-400 text-center w-28">التاريخ والوقت</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-3 text-center text-slate-600 font-semibold border border-slate-400">لا توجد سجلات مطابقة لمعايير التصفية الحالية.</td>
                  </tr>
                ) : (
                  filteredLogs.slice(0, 150).map((log, idx) => {
                    const actionColor =
                      log.action === 'delete' ? 'text-rose-800' :
                      log.action === 'login' ? 'text-emerald-800' :
                      log.action === 'create' ? 'text-teal-800' :
                      log.action === 'print' || log.action === 'export' ? 'text-purple-800' :
                      log.action === 'logout' ? 'text-slate-700' :
                      'text-sky-900';
                    return (
                      <tr key={`print-log-${log.id}`}>
                        <td className="p-1.5 border border-slate-400 text-center font-mono font-bold text-slate-700">{idx + 1}</td>
                        <td className={`p-1.5 border border-slate-400 text-center font-extrabold ${actionColor}`}>{log.action}</td>
                        <td className="p-1.5 border border-slate-400 font-extrabold text-slate-950">{log.name}</td>
                        <td className={`p-1.5 border border-slate-400 text-center font-extrabold ${log.role === 'admin' ? 'text-amber-800' : 'text-sky-900'}`}>{log.role === 'admin' ? 'مدير' : 'مناوب'}</td>
                        <td className="p-1.5 border border-slate-400 font-bold text-indigo-900">{log.target}</td>
                        <td className="p-1.5 border border-slate-400 font-semibold text-slate-800">{log.details}</td>
                        <td className="p-1.5 border border-slate-400 text-center font-mono font-semibold text-slate-700">
                          {new Date(log.timestamp).toLocaleString('ar-EG', {
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PrintReportSignatures
            preparedBy={currentUser.name}
            roles={[
              'مسؤول التدقيق الرقمي',
              'مدير المحطة',
              'مشرف الأمن السيبراني',
              'اعتماد مدير عام التشغيل',
            ]}
          />
        </PrintReportLayout>
      </div>
    </div>
  );
}
