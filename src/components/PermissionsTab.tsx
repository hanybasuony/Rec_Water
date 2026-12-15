import { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  UserCheck,
  Search,
  Save,
  RotateCcw,
  Check,
  Lock,
  LayoutGrid,
  Sliders,
  AlertTriangle,
  Copy,
  CheckSquare,
  XSquare,
  Building2,
  Printer,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { ActionPermissionKey, AppUser, Station, TabPermissionKey, UserPermissions } from '../types';
import {
  ACTION_PERMISSION_DEFINITIONS,
  PERMISSION_PRESETS,
  TAB_PERMISSION_DEFINITIONS,
  countEnabledPermissions,
  resolveUserPermissions,
} from '../lib/permissions';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

interface PermissionsTabProps {
  users: AppUser[];
  stations: Station[];
  selectedStationId: string;
  currentUser: AppUser | null;
  onUpdateCurrentUserPermissions?: (userId: string, permissions: UserPermissions) => void;
  setErrorMessage: (msg: string) => void;
  initialSelectedUserId?: string | null;
  stationName?: string;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
}

export function PermissionsTab({
  users,
  stations,
  selectedStationId,
  currentUser,
  onUpdateCurrentUserPermissions,
  setErrorMessage,
  initialSelectedUserId,
  stationName,
  permissions,
  logoUrl,
  isEmbedded = false,
}: PermissionsTabProps) {
  const canExportPrint = permissions?.actions.exportAndPrint ?? true;
  const [selectedUserId, setSelectedUserId] = useState<string>(() => {
    if (initialSelectedUserId) return initialSelectedUserId;
    const firstOperator = users.find(u => u.role !== 'admin');
    return firstOperator?.id || users[0]?.id || currentUser?.id || '';
  });
  const [userSearch, setUserSearch] = useState<string>('');
  const [draftPermissions, setDraftPermissions] = useState<UserPermissions>(() =>
    resolveUserPermissions(users.find(u => u.id === selectedUserId) || currentUser)
  );
  const [saving, setSaving] = useState<boolean>(false);
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [copyFromUserId, setCopyFromUserId] = useState<string>('');

  useEffect(() => {
    if (initialSelectedUserId && users.some(u => u.id === initialSelectedUserId)) {
      setSelectedUserId(initialSelectedUserId);
    }
  }, [initialSelectedUserId, users]);

  // Keep selectedUserId valid if users list loads or changes
  useEffect(() => {
    if (users.length === 0) return;
    if (!selectedUserId || !users.some(u => u.id === selectedUserId)) {
      const preferred = users.find(u => u.role !== 'admin') || users[0];
      if (preferred) {
        setSelectedUserId(preferred.id);
      }
    }
  }, [users, selectedUserId]);

  const selectedUser = useMemo(
    () => users.find(u => u.id === selectedUserId) || null,
    [users, selectedUserId]
  );

  // Sync draft permissions whenever selected user or their stored permissions change
  useEffect(() => {
    if (selectedUser) {
      setDraftPermissions(resolveUserPermissions(selectedUser));
    }
  }, [selectedUser]);

  const savedPermissions = useMemo(
    () => resolveUserPermissions(selectedUser),
    [selectedUser]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (!selectedUser) return false;
    return JSON.stringify(draftPermissions) !== JSON.stringify(savedPermissions);
  }, [draftPermissions, savedPermissions, selectedUser]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(u => {
      const stName =
        u.role === 'admin'
          ? 'مدير عام المنطقة'
          : u.stationName || stations.find(s => s.id === u.stationId)?.name || '';
      return (
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        stName.toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, stations]);

  const isMainAdminAccount = selectedUser?.id === 'default-admin';

  const isTabLocked = (key: TabPermissionKey) =>
    isMainAdminAccount && (key === 'users' || key === 'permissions' || key === 'report');

  const isActionLocked = (key: ActionPermissionKey) =>
    isMainAdminAccount && key === 'switchStations';

  const toggleTabPermission = (key: TabPermissionKey) => {
    if (isTabLocked(key)) return;
    setDraftPermissions(prev => ({
      ...prev,
      tabs: {
        ...prev.tabs,
        [key]: !prev.tabs[key],
      },
    }));
  };

  const toggleActionPermission = (key: ActionPermissionKey) => {
    if (isActionLocked(key)) return;
    setDraftPermissions(prev => ({
      ...prev,
      actions: {
        ...prev.actions,
        [key]: !prev.actions[key],
      },
    }));
  };

  const setAllTabs = (value: boolean) => {
    setDraftPermissions(prev => {
      const nextTabs = { ...prev.tabs };
      TAB_PERMISSION_DEFINITIONS.forEach(def => {
        if (!isTabLocked(def.key)) {
          nextTabs[def.key] = value;
        }
      });
      return { ...prev, tabs: nextTabs };
    });
  };

  const setAllActions = (value: boolean) => {
    setDraftPermissions(prev => {
      const nextActions = { ...prev.actions };
      ACTION_PERMISSION_DEFINITIONS.forEach(def => {
        if (!isActionLocked(def.key)) {
          nextActions[def.key] = value;
        }
      });
      return { ...prev, actions: nextActions };
    });
  };

  const applyPreset = (presetPermissions: UserPermissions) => {
    setDraftPermissions(() => {
      const next: UserPermissions = {
        tabs: { ...presetPermissions.tabs },
        actions: { ...presetPermissions.actions },
      };
      if (isMainAdminAccount) {
        next.tabs.users = true;
        next.tabs.permissions = true;
        next.tabs.report = true;
        next.actions.switchStations = true;
      }
      return next;
    });
  };

  const handleCopyFromUser = (sourceId: string) => {
    setCopyFromUserId(sourceId);
    const source = users.find(u => u.id === sourceId);
    if (!source) return;
    applyPreset(resolveUserPermissions(source));
  };

  const handleSavePermissions = async () => {
    if (!selectedUser) return;
    try {
      setSaving(true);
      setErrorMessage('');

      const targetDocRef = selectedUser.path
        ? doc(db, selectedUser.path)
        : doc(db, 'stations', selectedUser.stationId || selectedStationId, 'users', selectedUser.id);

      await setDoc(
        targetDocRef,
        {
          permissions: draftPermissions,
        },
        { merge: true }
      );

      if (onUpdateCurrentUserPermissions) {
        onUpdateCurrentUserPermissions(selectedUser.id, draftPermissions);
      }

      if ((window as any).logUserActivity) {
        const counts = countEnabledPermissions(draftPermissions);
        (window as any).logUserActivity(
          'update',
          'إدارة الصلاحيات',
          `تحديث صلاحيات الحساب (${selectedUser.name}) — الشاشات: ${counts.tabsEnabled}/${counts.tabsTotal}، العمليات: ${counts.actionsEnabled}/${counts.actionsTotal}`
        );
      }

      setSuccessMsg(`تم حفظ وتطبيق صلاحيات "${selectedUser.name}" بنجاح!`);
      setTimeout(() => setSuccessMsg(''), 3500);
    } catch (err: any) {
      console.error('Error saving permissions:', err);
      setErrorMessage(`حدث خطأ أثناء حفظ الصلاحيات: ${err.message || err}`);
    } finally {
      setSaving(false);
    }
  };

  const counts = countEnabledPermissions(draftPermissions);

  const tabCategories = useMemo(() => {
    const groups: Record<string, typeof TAB_PERMISSION_DEFINITIONS> = {};
    TAB_PERMISSION_DEFINITIONS.forEach(item => {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    });
    return Object.entries(groups);
  }, []);

  const actionCategories = useMemo(() => {
    const groups: Record<string, typeof ACTION_PERMISSION_DEFINITIONS> = {};
    ACTION_PERMISSION_DEFINITIONS.forEach(item => {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    });
    return Object.entries(groups);
  }, []);

  const selectedStationName = selectedUser
    ? selectedUser.role === 'admin'
      ? 'مدير عام المنطقة'
      : selectedUser.stationName ||
        stations.find(s => s.id === (selectedUser.stationId || selectedStationId))?.name ||
        'المحطة الرئيسية'
    : '—';

  return (
    <div className="space-y-3" dir="rtl">
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 rounded-xl flex items-center gap-2 text-xs font-bold shadow-2xs no-print">
          <Check className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Top Institutional Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div className="bg-gradient-to-b from-sky-50/85 via-white to-white border border-sky-200 border-t-[3px] border-t-sky-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div className="min-w-0">
            <span className="text-[11px] text-slate-600 font-bold block">الحساب المحدد</span>
            <span className="text-sm font-extrabold text-slate-900 mt-0.5 block truncate">
              {selectedUser?.name || 'لم يُحدد'}
            </span>
            <span className="text-[10px] text-sky-800 font-semibold truncate block">
              {selectedStationName}
            </span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <UserCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-emerald-50/85 via-white to-white border border-emerald-200 border-t-[3px] border-t-emerald-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">الشاشات المصرحة</span>
            <span className="text-xl font-extrabold text-emerald-900 mt-0.5 block tabular-nums">
              {counts.tabsEnabled} / {counts.tabsTotal}
            </span>
            <span className="text-[10px] text-slate-500 block">تبويبات النظام المرئية</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <LayoutGrid className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-gradient-to-b from-indigo-50/85 via-white to-white border border-indigo-200 border-t-[3px] border-t-indigo-600 rounded-xl p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">العمليات المفعّلة</span>
            <span className="text-xl font-extrabold text-indigo-900 mt-0.5 block tabular-nums">
              {counts.actionsEnabled} / {counts.actionsTotal}
            </span>
            <span className="text-[10px] text-slate-500 block">صلاحيات التشغيل والتحرير</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Sliders className="w-4 h-4" />
          </div>
        </div>

        <div
          className={`bg-gradient-to-b via-white to-white border rounded-xl p-3 flex items-center justify-between shadow-2xs border-t-[3px] ${
            hasUnsavedChanges
              ? 'from-amber-50/90 border-amber-300 border-t-amber-500'
              : 'from-slate-50/90 border-slate-200 border-t-slate-500'
          }`}
        >
          <div>
            <span className="text-[11px] text-slate-600 font-bold block">حالة المزامنة</span>
            <span
              className={`text-sm font-extrabold mt-0.5 block ${
                hasUnsavedChanges ? 'text-amber-800' : 'text-slate-800'
              }`}
            >
              {hasUnsavedChanges ? 'تعديلات بانتظار الحفظ' : 'محفوظة ومُفعّلة'}
            </span>
            <span className="text-[10px] text-slate-500 block">تطبيق فوري على الحساب</span>
          </div>
          <div
            className={`w-9 h-9 rounded-lg text-white flex items-center justify-center shrink-0 shadow-2xs ${
              hasUnsavedChanges ? 'bg-amber-500' : 'bg-slate-600'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start no-print">
        {/* Accounts Selector Column */}
        <section className="lg:col-span-4 bg-white border border-slate-200 border-t-[3px] border-t-slate-700 rounded-xl p-3 shadow-2xs">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 mb-2.5">
            <div>
              <h3 className="text-xs font-extrabold text-slate-900">حسابات المحطات والمستخدمين</h3>
              <p className="text-[10px] text-slate-500">اختر الحساب لضبط صلاحياته التفصيلية</p>
            </div>
            <span className="text-[11px] font-bold text-slate-600 tabular-nums">{users.length} حساب</span>
          </div>

          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="بحث بالاسم أو المحطة..."
              className="w-full bg-slate-50 border border-slate-300 text-slate-900 pr-8 pl-2.5 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 focus:bg-white"
            />
          </div>

          <div className="space-y-1.5 max-h-[540px] overflow-y-auto">
            {filteredUsers.map(user => {
              const isSelected = user.id === selectedUser?.id;
              const uPerms = resolveUserPermissions(user);
              const uCounts = countEnabledPermissions(uPerms);
              const stLabel =
                user.role === 'admin'
                  ? 'مدير عام المنطقة'
                  : user.stationName ||
                    stations.find(s => s.id === (user.stationId || selectedStationId))?.name ||
                    'المحطة الرئيسية';

              return (
                <button
                  key={user.id}
                  type="button"
                  onClick={() => setSelectedUserId(user.id)}
                  className={`w-full text-right p-2.5 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-sky-50/90 border-sky-400 shadow-2xs'
                      : 'bg-white border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-slate-900 truncate">{user.name}</span>
                        {user.id === currentUser?.id && (
                          <span className="text-[10px] font-bold text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded whitespace-nowrap">
                            الحالي
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500">
                        <Building2 className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span className="truncate font-semibold text-slate-700">{stLabel}</span>
                      </div>
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${
                        user.role === 'admin'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {user.role === 'admin' ? 'مدير النظام' : 'مسؤول وردية'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-100 text-[10px] text-slate-500 tabular-nums">
                    <span className="font-mono text-slate-600" dir="ltr">@{user.username}</span>
                    <span className="font-bold text-slate-700">
                      {uCounts.tabsEnabled}/{uCounts.tabsTotal} شاشة · {uCounts.actionsEnabled}/{uCounts.actionsTotal} عملية
                    </span>
                  </div>
                </button>
              );
            })}

            {filteredUsers.length === 0 && (
              <div className="text-center py-6 text-xs text-slate-500">
                لا توجد حسابات مطابقة لنتيجة البحث.
              </div>
            )}
          </div>
        </section>

        {/* Detailed Permissions Matrix Column */}
        <section className="lg:col-span-8 space-y-3">
          {selectedUser ? (
            <>
              {/* Action Toolbar & Presets */}
              <div className="bg-white border border-slate-200 border-t-[3px] border-t-sky-600 rounded-xl p-3.5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 pb-3">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-sky-700" />
                      صلاحيات الحساب: <span className="text-sky-800">{selectedUser.name}</span>
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      التحكم الدقيق في الشاشات الظاهرة للمستخدم والعمليات المسموح بتنفيذها داخل المحطة
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {canExportPrint && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerInstitutionalPrint({
                            isEmbedded,
                            setErrorMessage,
                            sectionTitle: 'إدارة الصلاحيات',
                            details: `طباعة مصفوفة الصلاحيات المؤسسية للحساب (${selectedUser.name})`,
                          })
                        }
                        className="bg-sky-700 hover:bg-sky-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        طباعة مصفوفة الصلاحيات
                      </button>
                    )}

                    {hasUnsavedChanges && (
                      <button
                        type="button"
                        onClick={() => setDraftPermissions(savedPermissions)}
                        className="bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        تراجع
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={saving || !hasUnsavedChanges}
                      onClick={handleSavePermissions}
                      className={`px-4 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        hasUnsavedChanges
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-xs'
                          : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                      }`}
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'جاري الحفظ...' : 'حفظ وتطبيق الصلاحيات'}
                    </button>
                  </div>
                </div>

                {isMainAdminAccount && (
                  <div className="bg-amber-50/80 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-900 flex items-center gap-2 font-semibold">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>
                      حساب مدير عام المنطقة يحتفظ افتراضياً بصلاحية الوصول لإدارة المستخدمين والصلاحيات والتنقل بين المحطات لضمان عدم تعطل إدارة النظام.
                    </span>
                  </div>
                )}

                {/* Quick Presets & Copy From User */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                  <div className="md:col-span-8">
                    <span className="block text-[11px] font-bold text-slate-700 mb-1.5">
                      قوالب الصلاحيات الجاهزة (تطبيق سريع):
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {PERMISSION_PRESETS.map(preset => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyPreset(preset.permissions)}
                          title={preset.description}
                          className="bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-slate-800 hover:text-sky-900 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer text-center whitespace-nowrap truncate"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                      <Copy className="w-3 h-3 text-slate-500" />
                      نسخ صلاحيات من حساب آخر:
                    </label>
                    <select
                      value={copyFromUserId}
                      onChange={(e) => handleCopyFromUser(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none focus:border-sky-600"
                    >
                      <option value="">— اختر حساباً للنسخ منه —</option>
                      {users
                        .filter(u => u.id !== selectedUser.id)
                        .map(u => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.role === 'admin' ? 'مدير' : u.stationName || 'محطة'})
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 1: Screen / Tab Visibility Permissions */}
              <div className="bg-white border border-slate-200 border-t-[3px] border-t-emerald-600 rounded-xl p-3.5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <div>
                    <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <LayoutGrid className="w-4 h-4 text-emerald-700" />
                      أولاً: صلاحيات الوصول للشاشات والتبويبات ({counts.tabsEnabled} / {counts.tabsTotal})
                    </h3>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      تحديد التبويبات التي تظهر في القائمة الجانبية ويُسمح للمستخدم بفتحها
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAllTabs(true)}
                      className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllTabs(false)}
                      className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <XSquare className="w-3.5 h-3.5" />
                      إلغاء الكل
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {tabCategories.map(([catName, items]) => (
                    <div key={catName} className="space-y-1.5">
                      <div className="text-[11px] font-extrabold text-slate-500 px-1">{catName}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {items.map(item => {
                          const enabled = !!draftPermissions.tabs[item.key];
                          const locked = isTabLocked(item.key);
                          return (
                            <div
                              key={item.key}
                              onClick={() => !locked && toggleTabPermission(item.key)}
                              className={`border rounded-xl p-2.5 flex items-center justify-between gap-2.5 transition-all ${
                                locked
                                  ? 'bg-slate-50 border-slate-200 cursor-not-allowed opacity-80'
                                  : enabled
                                  ? 'bg-emerald-50/45 border-emerald-200 hover:border-emerald-300 cursor-pointer'
                                  : 'bg-white border-slate-200 hover:bg-slate-50 cursor-pointer'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-extrabold text-slate-900">{item.label}</span>
                                  {item.sensitive && (
                                    <span className="text-[9px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.2 rounded">
                                      حساسة
                                    </span>
                                  )}
                                  {locked && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                                </div>
                                <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                                  {item.description}
                                </p>
                              </div>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={enabled}
                                disabled={locked}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleTabPermission(item.key);
                                }}
                                className={`w-10 h-5.5 rounded-full transition-colors p-0.5 shrink-0 flex items-center ${
                                  enabled ? 'bg-emerald-600 justify-start' : 'bg-slate-300 justify-end'
                                } ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                              >
                                <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs block" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 2: Granular Operational & Administrative Action Permissions */}
              <div className="bg-white border border-slate-200 border-t-[3px] border-t-indigo-600 rounded-xl p-3.5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <div>
                    <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Sliders className="w-4 h-4 text-indigo-700" />
                      ثانياً: صلاحيات العمليات والإجراءات التفصيلية ({counts.actionsEnabled} / {counts.actionsTotal})
                    </h3>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      التحكم الدقيق في أزرار التشغيل، تعديل الجداول، الطباعة، والإجراءات الإدارية
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAllActions(true)}
                      className="bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllActions(false)}
                      className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <XSquare className="w-3.5 h-3.5" />
                      إلغاء الكل
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {actionCategories.map(([catName, items]) => (
                    <div key={catName} className="space-y-1.5">
                      <div className="text-[11px] font-extrabold text-slate-500 px-1">{catName}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {items.map(item => {
                          const enabled = !!draftPermissions.actions[item.key];
                          const locked = isActionLocked(item.key);
                          return (
                            <div
                              key={item.key}
                              onClick={() => !locked && toggleActionPermission(item.key)}
                              className={`border rounded-xl p-2.5 flex items-center justify-between gap-2.5 transition-all ${
                                locked
                                  ? 'bg-slate-50 border-slate-200 cursor-not-allowed opacity-80'
                                  : enabled
                                  ? 'bg-indigo-50/40 border-indigo-200 hover:border-indigo-300 cursor-pointer'
                                  : 'bg-white border-slate-200 hover:bg-slate-50 cursor-pointer'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-extrabold text-slate-900">{item.label}</span>
                                  {item.sensitive && (
                                    <span className="text-[9px] font-bold text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded flex items-center gap-0.5">
                                      <AlertTriangle className="w-2.5 h-2.5" />
                                      متقدمة
                                    </span>
                                  )}
                                  {locked && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                                </div>
                                <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                                  {item.description}
                                </p>
                              </div>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={enabled}
                                disabled={locked}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleActionPermission(item.key);
                                }}
                                className={`w-10 h-5.5 rounded-full transition-colors p-0.5 shrink-0 flex items-center ${
                                  enabled ? 'bg-indigo-600 justify-start' : 'bg-slate-300 justify-end'
                                } ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                              >
                                <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs block" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              لا توجد حسابات متاحة حالياً لتعديل الصلاحيات.
            </div>
          )}
        </section>
      </div>

      {/* Printable Institutional Permissions Audit Report */}
      <div id="printablePermissionsReport" className="hidden print:block printable-report-sheet bg-white text-slate-900 p-0" dir="rtl">
        <PrintReportLayout
          docCode="WOLS-PRM-01"
          title="التقرير المؤسسي ومصفوفة الصلاحيات التفصيلية للمستخدمين"
          subtitle="مراجعة صلاحيات الوصول إلى الشاشات الـ ١٣ والعمليات التشغيلية والإدارية الـ ١٢"
          stationName={stationName || 'كافة المحطات'}
          preparedBy={currentUser?.name}
          logoUrl={logoUrl}
          classification="وثيقة تدقيق وحوكمة الصلاحيات"
        >
          <div className="space-y-4 text-[10.5px]">
            <div>
              <h3 className="text-[13px] font-black text-sky-950 border-b-2 border-sky-800 pb-1 mb-2">
                أولاً: الملخص الإجمالي لصلاحيات كافة حسابات المنظومة ({users.length} حساب)
              </h3>
              <table className="w-full text-center border-collapse border-2 border-sky-950 tabular-nums bg-white">
                <thead>
                  <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                    <th className="p-1.5 border border-slate-400 text-right">المستخدم</th>
                    <th className="p-1.5 border border-slate-400">المحطة</th>
                    <th className="p-1.5 border border-slate-400">الدور</th>
                    <th className="p-1.5 border border-slate-400">الشاشات المصرحة</th>
                    <th className="p-1.5 border border-slate-400">العمليات المفعلة</th>
                    <th className="p-1.5 border border-slate-400">التنقل بين المحطات</th>
                    <th className="p-1.5 border border-slate-400">النسخ الاحتياطي</th>
                    <th className="p-1.5 border border-slate-400">حذف السجلات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => {
                    const uPerms = u.id === selectedUser?.id ? draftPermissions : resolveUserPermissions(u);
                    const uCounts = countEnabledPermissions(uPerms);
                    const stLabel =
                      u.role === 'admin'
                        ? 'مدير عام المنطقة'
                        : u.stationName || stations.find(s => s.id === (u.stationId || selectedStationId))?.name || 'المحطة الرئيسية';
                    return (
                      <tr key={`perm-audit-${u.id}`}>
                        <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{u.name}</td>
                        <td className="p-1.5 border border-slate-400 text-sky-950 font-bold">{stLabel}</td>
                        <td className={`p-1.5 border border-slate-400 font-extrabold ${u.role === 'admin' ? 'text-amber-800' : 'text-sky-900'}`}>{u.role === 'admin' ? 'مدير النظام' : 'مسؤول وردية'}</td>
                        <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-indigo-800">{uCounts.tabsEnabled} / {uCounts.tabsTotal}</td>
                        <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-purple-800">{uCounts.actionsEnabled} / {uCounts.actionsTotal}</td>
                        <td className={`p-1.5 border border-slate-400 font-extrabold ${uPerms.actions.switchStations ? 'text-emerald-800' : 'text-rose-800'}`}>{uPerms.actions.switchStations ? 'نعم' : 'لا'}</td>
                        <td className={`p-1.5 border border-slate-400 font-extrabold ${uPerms.tabs.backup ? 'text-emerald-800' : 'text-rose-800'}`}>{uPerms.tabs.backup ? 'نعم' : 'لا'}</td>
                        <td className={`p-1.5 border border-slate-400 font-extrabold ${uPerms.actions.deleteLogs ? 'text-emerald-800' : 'text-rose-800'}`}>{uPerms.actions.deleteLogs ? 'نعم' : 'لا'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {selectedUser && (
              <div className="grid grid-cols-2 print-grid-cols-2 gap-4 page-break">
                <div>
                  <h3 className="text-[13px] font-black text-indigo-950 border-b-2 border-indigo-800 pb-1 mb-2">
                    ثانياً: مصفوفة الشاشات للحساب المحدد ({selectedUser.name})
                  </h3>
                  <table className="w-full text-right border-collapse border-2 border-sky-950 bg-white">
                    <thead>
                      <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                        <th className="p-1.5 border border-slate-400">الشاشة / التبويب</th>
                        <th className="p-1.5 border border-slate-400 text-center w-20">التصنيف</th>
                        <th className="p-1.5 border border-slate-400 text-center w-16">الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {TAB_PERMISSION_DEFINITIONS.map(def => (
                        <tr key={`ptab-${def.key}`}>
                          <td className="p-1.5 border border-slate-400 font-extrabold text-slate-950">{def.label}</td>
                          <td className="p-1.5 border border-slate-400 text-center text-sky-900 font-bold">{def.category}</td>
                          <td className={`p-1.5 border border-slate-400 text-center font-black ${draftPermissions.tabs[def.key] ? 'text-emerald-800' : 'text-rose-800'}`}>
                            {draftPermissions.tabs[def.key] ? 'مصرح' : 'محجوب'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="text-[13px] font-black text-purple-950 border-b-2 border-purple-800 pb-1 mb-2">
                    ثالثاً: مصفوفة العمليات للحساب المحدد ({selectedUser.name})
                  </h3>
                  <table className="w-full text-right border-collapse border-2 border-sky-950 bg-white">
                    <thead>
                      <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                        <th className="p-1.5 border border-slate-400">العملية / الإجراء</th>
                        <th className="p-1.5 border border-slate-400 text-center w-20">التصنيف</th>
                        <th className="p-1.5 border border-slate-400 text-center w-16">الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ACTION_PERMISSION_DEFINITIONS.map(def => (
                        <tr key={`pact-${def.key}`}>
                          <td className="p-1.5 border border-slate-400 font-extrabold text-slate-950">{def.label}</td>
                          <td className="p-1.5 border border-slate-400 text-center text-sky-900 font-bold">{def.category}</td>
                          <td className={`p-1.5 border border-slate-400 text-center font-black ${draftPermissions.actions[def.key] ? 'text-emerald-800' : 'text-rose-800'}`}>
                            {draftPermissions.actions[def.key] ? 'مفعّل' : 'مقيد'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <PrintReportSignatures
            preparedBy={currentUser?.name}
            roles={[
              'مسؤول إدارة الصلاحيات',
              'مراجع أمن النظام',
              'مدير عام التشغيل',
              'الاعتماد الإداري',
            ]}
          />
        </PrintReportLayout>
      </div>
    </div>
  );
}
