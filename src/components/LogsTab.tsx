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
  Info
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
import { AppUser } from '../types';

interface ActivityLog {
  id: string;
  userId: string;
  username: string;
  name: string;
  role: 'admin' | 'operator';
  stationId: string;
  stationName: string;
  action: 'login' | 'logout' | 'create' | 'update' | 'delete' | 'edit';
  target: string;
  details: string;
  timestamp: number;
}

interface LogsTabProps {
  selectedStationId: string;
  currentUser: AppUser;
  setErrorMessage: (msg: string) => void;
}

export function LogsTab({ 
  selectedStationId, 
  currentUser, 
  setErrorMessage 
}: LogsTabProps) {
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
    if (currentUser.role !== 'admin') {
      setErrorMessage('عذراً، هذه الصلاحية مخصصة لمدير النظام فقط.');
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
        return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'logout':
        return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
      case 'create':
        return 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
      case 'delete':
        return 'bg-red-500/10 text-red-400 border-red-500/20';
      case 'update':
      case 'edit':
        return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
      default:
        return 'bg-gray-500/10 text-gray-400 border-gray-500/20';
    }
  };

  const getActionIcon = (action: string) => {
    switch (action) {
      case 'login':
        return <LogIn className="w-4 h-4 text-emerald-400" />;
      case 'logout':
        return <LogOut className="w-4 h-4 text-rose-400" />;
      case 'create':
        return <Activity className="w-4 h-4 text-cyan-400" />;
      case 'delete':
        return <Trash2 className="w-4 h-4 text-red-400" />;
      case 'update':
      case 'edit':
        return <Settings className="w-4 h-4 text-amber-400" />;
      default:
        return <Info className="w-4 h-4 text-gray-400" />;
    }
  };

  const filteredLogs = logs.filter(log => {
    // 1. Search Query Filter
    const queryLower = searchQuery.toLowerCase();
    const matchesSearch = 
      !queryLower ||
      log.name.toLowerCase().includes(queryLower) ||
      log.username.toLowerCase().includes(queryLower) ||
      log.details.toLowerCase().includes(queryLower) ||
      log.target.toLowerCase().includes(queryLower);

    // 2. Category Action Filter
    if (actionFilter === 'all') return matchesSearch;
    if (actionFilter === 'auth') return matchesSearch && (log.action === 'login' || log.action === 'logout');
    if (actionFilter === 'edits') return matchesSearch && (log.action === 'edit' || log.action === 'update');
    if (actionFilter === 'creations') return matchesSearch && (log.action === 'create');
    if (actionFilter === 'deletions') return matchesSearch && (log.action === 'delete');

    return matchesSearch;
  });

  // Calculate statistics
  const totalEdits = logs.filter(l => l.action === 'edit' || l.action === 'update').length;
  const totalLogins = logs.filter(l => l.action === 'login').length;
  const totalDeletions = logs.filter(l => l.action === 'delete').length;

  return (
    <div className="space-y-6" dir="rtl">
      {/* Alert Messaging */}
      {successMessage && (
        <div className="bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 px-4 py-3 rounded-xl flex items-center gap-2 animate-fade-in text-sm">
          <Check className="w-5 h-5 text-emerald-400" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Audit Stats Dashboard Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">إجمالي عمليات السجل</span>
            <span className="text-2xl font-black text-text-main mt-1 block">{logs.length}</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">آخر ١٥٠ عملية مسجلة</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-brand-cyan/10 flex items-center justify-center border border-brand-cyan/25">
            <Database className="w-6 h-6 text-brand-cyan" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">عمليات تعديل البيانات</span>
            <span className="text-2xl font-black text-amber-400 mt-1 block">{totalEdits}</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">سجل تحرير الحقول والجداول</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 flex items-center justify-center border border-amber-500/25">
            <Settings className="w-6 h-6 text-amber-400" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">عمليات الدخول بالنظام</span>
            <span className="text-2xl font-black text-emerald-400 mt-1 block">{totalLogins}</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">تسجيلات الولوج المصرحة</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center border border-emerald-500/25">
            <LogIn className="w-6 h-6 text-emerald-400" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-[#131a22] to-[#18212c] border border-border-custom rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-text-dim uppercase font-black tracking-widest block">عمليات الحذف</span>
            <span className="text-2xl font-black text-rose-500 mt-1 block">{totalDeletions}</span>
            <span className="text-[10px] text-text-dim mt-0.5 block">البيانات والحسابات المستبعدة</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-rose-500/10 flex items-center justify-center border border-rose-500/25">
            <Trash2 className="w-6 h-6 text-rose-500" />
          </div>
        </div>
      </div>

      {/* Control Bar: Filters, Search and Clear logs */}
      <div className="bg-[#12171f] border border-border-custom p-4 rounded-2xl shadow-xl flex flex-col md:flex-row gap-4 items-center justify-between">
        {/* Category filters */}
        <div className="flex flex-wrap gap-1.5 w-full md:w-auto">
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
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                actionFilter === filter.id
                  ? 'bg-brand-cyan/15 text-brand-cyan border-brand-cyan/40 shadow-inner'
                  : 'bg-transparent border-transparent text-text-dim hover:text-text-main hover:bg-[#1a212c]'
              }`}
            >
              {filter.icon}
              <span>{filter.label}</span>
            </button>
          ))}
        </div>

        {/* Search input & Clear Action */}
        <div className="flex items-center gap-3 w-full md:w-auto md:max-w-md flex-1 justify-end">
          <div className="relative w-full">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-dim" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="البحث في السجل..."
              className="w-full bg-panel border border-border-custom text-text-main pr-10 pl-4 py-2 rounded-xl text-xs outline-none focus:border-brand-cyan/60"
            />
          </div>

          {currentUser.role === 'admin' && (
            <button
              onClick={() => setShowClearConfirm(true)}
              className="bg-rose-950/20 hover:bg-rose-950/40 text-rose-400 border border-rose-500/20 px-4 py-2 rounded-xl text-xs font-black cursor-pointer flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              تفريغ السجل
            </button>
          )}
        </div>
      </div>

      {/* Main Logs Table / Timeline */}
      <div className="bg-panel border border-border-custom rounded-2xl shadow-xl overflow-hidden">
        {loading ? (
          <div className="p-16 text-center text-text-dim flex flex-col items-center justify-center gap-3">
            <span className="w-8 h-8 rounded-full border-2 border-brand-cyan border-t-transparent animate-spin"></span>
            <span className="text-xs font-bold">جاري تحميل سجل العمليات والمراقبة الرقمية...</span>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-16 text-center text-text-dim flex flex-col items-center justify-center gap-3">
            <Info className="w-8 h-8 text-text-dim/40" />
            <span className="text-xs font-bold">لا توجد عمليات مسجلة مطابقة للفلاتر المحددة حالياً.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="bg-[#12171f] border-b border-border-custom text-text-dim font-black">
                  <th className="p-4 w-12 text-center">النوع</th>
                  <th className="p-4 w-32">المستخدم</th>
                  <th className="p-4 w-24">المستوى</th>
                  <th className="p-4 w-36">التبويب المستهدف</th>
                  <th className="p-4">تفاصيل التعديل والحدث</th>
                  <th className="p-4 w-32">الوقت والتاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-custom/40">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#151b24] transition-colors">
                    <td className="p-4 text-center">
                      <div className="flex items-center justify-center">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${getActionBadgeColor(log.action)}`}>
                          {getActionIcon(log.action)}
                        </div>
                      </div>
                    </td>
                    <td className="p-4 font-black text-text-main">
                      <div className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-text-dim" />
                        <div className="flex flex-col">
                          <span>{log.name}</span>
                          <span className="text-[10px] text-text-dim font-mono">{log.username}</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        log.role === 'admin' 
                          ? 'bg-brand-amber/10 text-brand-amber border border-brand-amber/10' 
                          : 'bg-brand-cyan/10 text-brand-cyan border border-brand-cyan/10'
                      }`}>
                        {log.role === 'admin' ? 'مدير' : 'مناوب'}
                      </span>
                    </td>
                    <td className="p-4 font-bold text-text-main">
                      <span className="bg-panel-alt px-2.5 py-1 rounded-lg border border-border-custom text-[11px]">
                        {log.target}
                      </span>
                    </td>
                    <td className="p-4 text-text-main font-semibold leading-relaxed max-w-sm">
                      <p className="line-clamp-2" title={log.details}>
                        {log.details}
                      </p>
                    </td>
                    <td className="p-4 text-text-dim font-mono font-bold whitespace-nowrap">
                      <div className="flex items-center gap-1 text-[11px]">
                        <Clock className="w-3.5 h-3.5 text-text-dim/60" />
                        <span>
                          {new Date(log.timestamp).toLocaleDateString('ar-EG', {
                            month: '2-digit',
                            day: '2-digit'
                          })}
                        </span>
                        <span>|</span>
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
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in no-print">
          <div className="bg-[#131a22] border-2 border-rose-500/40 rounded-2xl max-w-md w-full p-6 shadow-2xl relative">
            <h3 className="text-lg font-black text-rose-400 flex items-center gap-2 mb-3">
              <Trash2 className="w-5 h-5 text-rose-500" />
              تأكيد إفراغ سجل النشاطات بالكامل؟
            </h3>
            <p className="text-xs text-text-dim leading-relaxed mb-6">
              تحذير: سيؤدي هذا الإجراء إلى مسح وتصفير كافة سجلات النشاطات، الدخول، الخروج وتعديلات المستخدمين السابقة لمحطة 
              <span className="text-brand-cyan font-bold mx-1">({currentUser.stationName})</span> بشكل نهائي وغير قابل للاسترجاع. هل أنت متأكد من المتابعة؟
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="bg-panel border border-border-custom hover:border-border-custom-hover px-4 py-2.5 rounded-xl text-xs font-bold text-text-dim hover:text-text-main cursor-pointer"
              >
                إلغاء الأمر
              </button>
              <button
                onClick={handleClearLogs}
                className="bg-rose-600 hover:bg-rose-500 text-white font-black px-5 py-2.5 rounded-xl text-xs cursor-pointer flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                تأكيد المسح النهائي
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
