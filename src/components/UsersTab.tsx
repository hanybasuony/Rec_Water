import React, { useState } from 'react';
import { 
  Plus, 
  Trash2, 
  Edit, 
  Eye, 
  EyeOff, 
  Shield, 
  User, 
  Key, 
  Check, 
  X,
  UserPlus,
  ShieldCheck,
  Printer
} from 'lucide-react';
import { 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc 
} from 'firebase/firestore';
import { db } from '../firebase';
import { AppUser, Station, UserPermissions } from '../types';
import { countEnabledPermissions, resolveUserPermissions } from '../lib/permissions';
import { hashPasswordSha256 } from '../lib/crypto';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './PrintReportChrome';

interface UsersTabProps {
  selectedStationId: string;
  users: AppUser[];
  currentUser: AppUser | null;
  setErrorMessage: (msg: string) => void;
  stations: Station[];
  onOpenPermissions?: (userId: string) => void;
  stationName?: string;
  permissions?: UserPermissions;
  logoUrl?: string;
  isEmbedded?: boolean;
}

export function UsersTab({ 
  selectedStationId, 
  users, 
  currentUser, 
  setErrorMessage,
  stations,
  onOpenPermissions,
  stationName,
  permissions,
  logoUrl,
  isEmbedded = false,
}: UsersTabProps) {
  const canExportPrint = permissions?.actions.exportAndPrint ?? true;
  // Form state
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'operator'>('operator');
  const [assignedStationId, setAssignedStationId] = useState(selectedStationId);
  
  // Editing state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  // Success message state
  const [successMessage, setSuccessMessage] = useState('');

  // Custom delete confirmation modal state
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<AppUser | null>(null);

  // Sync assigned station if the selected station in header changes
  React.useEffect(() => {
    if (!editingUserId) {
      setAssignedStationId(selectedStationId);
    }
  }, [selectedStationId, editingUserId]);
  
  // Show/hide passwords
  const [showPasswords, setShowPasswords] = useState<{ [userId: string]: boolean }>({});

  const togglePasswordVisibility = (userId: string) => {
    setShowPasswords(prev => ({
      ...prev,
      [userId]: !prev[userId]
    }));
  };

  const handleAddOrEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !username.trim() || (!editingUserId && !password.trim())) {
      setErrorMessage('يرجى ملء جميع الحقول المطلوبة.');
      return;
    }

    try {
      const cleanUsername = username.trim().toLowerCase();
      
      // Check for duplicate username (except when editing and keeping the same)
      const usernameExists = users.some(u => 
        u.username.toLowerCase() === cleanUsername && u.id !== editingUserId
      );
      if (usernameExists) {
        setErrorMessage('اسم المستخدم هذا مستخدم بالفعل. يرجى اختيار اسم مستخدم آخر.');
        return;
      }

      // Ensure only one admin account is allowed for the ENTIRE application
      if (role === 'admin') {
        const adminExists = users.some(u => 
          u.role === 'admin' && 
          u.id !== editingUserId
        );
        if (adminExists) {
          setErrorMessage('يُسمح بوجود حساب مدير (أدمن) واحد فقط للتطبيق بالكامل.');
          return;
        }
      }

      // Ensure each station has only one user account total (regardless of role)
      const stationUserExists = users.some(u => 
        u.stationId === assignedStationId && 
        u.id !== editingUserId
      );
      if (stationUserExists) {
        setErrorMessage('يُسمح بحساب مستخدم واحد فقط لكل محطة.');
        return;
      }

      const assignedStation = stations.find(s => s.id === assignedStationId) || stations.find(s => s.id === selectedStationId) || { name: 'المحطة الحالية' };
      const stName = (assignedStation as any).name || 'المحطة الحالية';

      const isEditing = !!editingUserId;
      const trimmedPass = password.trim();
      const computedHash = trimmedPass ? await hashPasswordSha256(trimmedPass) : undefined;

      if (editingUserId) {
        // Edit existing user
        const oldUser = users.find(u => u.id === editingUserId);
        const oldStationId = oldUser?.stationId || selectedStationId;
        const resolvedHash =
          computedHash ||
          oldUser?.passwordHash ||
          (oldUser?.password ? await hashPasswordSha256(oldUser.password) : undefined);

        const payload: Record<string, any> = {
          id: editingUserId,
          name: name.trim(),
          username: cleanUsername,
          role: role,
          stationId: assignedStationId,
          stationName: stName,
          createdAt: oldUser?.createdAt || Date.now(),
          ...(resolvedHash ? { passwordHash: resolvedHash } : {}),
          ...(oldUser?.permissions ? { permissions: oldUser.permissions } : {}),
        };

        // If the station was changed, delete from old subcollection and save in new subcollection!
        if (oldStationId !== assignedStationId) {
          await deleteDoc(doc(db, 'stations', oldStationId, 'users', editingUserId));
          const newUserRef = doc(db, 'stations', assignedStationId, 'users', editingUserId);
          await setDoc(newUserRef, payload);
        } else {
          const userRef = doc(db, 'stations', assignedStationId, 'users', editingUserId);
          await setDoc(userRef, payload, { merge: true });
        }
        setEditingUserId(null);
      } else {
        // Add new user with SHA-256 password hash (no plaintext password stored)
        const newId = Math.random().toString(36).slice(2, 10);
        const userRef = doc(db, 'stations', assignedStationId, 'users', newId);
        await setDoc(userRef, {
          id: newId,
          name: name.trim(),
          username: cleanUsername,
          passwordHash: computedHash,
          role: role,
          stationId: assignedStationId,
          stationName: stName,
          createdAt: Date.now()
        });
      }

      // Show temporary success message
      setSuccessMessage(isEditing ? 'تم حفظ تعديلات الحساب بنجاح!' : 'تم إضافة الحساب الجديد بنجاح!');
      setErrorMessage('');
      
      if ((window as any).logUserActivity) {
        (window as any).logUserActivity(
          isEditing ? 'update' : 'create',
          'المستخدمين',
          isEditing 
            ? `تعديل بيانات حساب المستخدم (${name.trim()}) ذو الصلاحية (${role === 'admin' ? 'مدير' : 'مناوب'})` 
            : `إنشاء حساب مستخدم جديد باسم (${name.trim()}) وبصلاحية (${role === 'admin' ? 'مدير' : 'مناوب'})`
        );
      }

      setTimeout(() => setSuccessMessage(''), 4000);

      // Reset form
      setName('');
      setUsername('');
      setPassword('');
      setRole('operator');
      setAssignedStationId(selectedStationId);
    } catch (err: any) {
      console.error("Error saving user:", err);
      setErrorMessage(`حدث خطأ أثناء حفظ الحساب: ${err.message || err}`);
      setSuccessMessage('');
    }
  };

  const handleEditClick = (user: AppUser) => {
    setErrorMessage('');
    setSuccessMessage('');
    setEditingUserId(user.id);
    setName(user.name);
    setUsername(user.username);
    setPassword('');
    setRole(user.role);
    setAssignedStationId(user.stationId || selectedStationId);

    // Smooth scroll to the form section
    setTimeout(() => {
      const element = document.getElementById('user-form-section');
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
  };

  const handleDeleteUser = (userId: string) => {
    if (userId === currentUser?.id) {
      setErrorMessage('لا يمكنك حذف حسابك الحالي أثناء تسجيل الدخول.');
      return;
    }

    const userToDelete = users.find(u => u.id === userId);
    if (userToDelete?.username === 'admin' && userToDelete?.id === 'default-admin') {
      setErrorMessage('لا يمكن حذف حساب مدير النظام الافتراضي الرئيسي.');
      return;
    }

    setDeleteConfirmUser(userToDelete || null);
  };

  const confirmDeleteUser = async () => {
    if (!deleteConfirmUser) return;
    try {
      const userName = deleteConfirmUser.name;
      if (deleteConfirmUser.path) {
        await deleteDoc(doc(db, deleteConfirmUser.path));
      } else {
        const userStationId = deleteConfirmUser.stationId || selectedStationId;
        await deleteDoc(doc(db, 'stations', userStationId, 'users', deleteConfirmUser.id));
      }
      setDeleteConfirmUser(null);
      setSuccessMessage(`تم حذف حساب المستخدم "${userName}" بنجاح.`);
      setErrorMessage('');

      if ((window as any).logUserActivity) {
        (window as any).logUserActivity(
          'delete',
          'المستخدمين',
          `حذف حساب المستخدم (${userName}) ذو الصلاحية (${deleteConfirmUser.role === 'admin' ? 'مدير' : 'مناوب'})`
        );
      }

      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err: any) {
      console.error("Error deleting user:", err);
      setErrorMessage(`حدث خطأ أثناء حذف الحساب: ${err.message || err}`);
      setSuccessMessage('');
    }
  };

  const cancelEdit = () => {
    setEditingUserId(null);
    setName('');
    setUsername('');
    setPassword('');
    setRole('operator');
    setAssignedStationId(selectedStationId);
  };

  return (
    <div className="space-y-3" dir="rtl">
      {/* Intro section */}
      <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-700 shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">إدارة حسابات المستخدمين والمناوبين</h2>
              <div className="text-slate-600 text-xs mt-1 leading-relaxed">
                <p>هنا يمكنك إضافة وإدارة الحسابات المسموح لها بالدخول للمنظومة.</p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-bold">
                  <span className="text-amber-800">يُسمح بحساب مدير (أدمن) واحد فقط للتطبيق بالكامل</span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="text-sky-800">يُسمح بمستخدم واحد فقط لكل محطة</span>
                </div>
              </div>
            </div>
          </div>

          {canExportPrint && (
            <button
              type="button"
              onClick={() =>
                triggerInstitutionalPrint({
                  isEmbedded,
                  setErrorMessage,
                  sectionTitle: 'إدارة المستخدمين',
                  details: `طباعة الدليل المؤسسي لحسابات المستخدمين (${users.length} حساب)`,
                })
              }
              className="bg-sky-700 hover:bg-sky-800 text-white transition-colors flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة دليل المستخدمين
            </button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 no-print">
        {/* User Form */}
        <section id="user-form-section" className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-3.5 h-fit shadow-2xs">
          {successMessage && (
            <div className="mb-3 p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-bold text-center">
              {successMessage}
            </div>
          )}
          <div className="border-b border-slate-200 pb-2.5 mb-3 flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-sky-700" />
              {editingUserId ? 'تعديل بيانات حساب قائم' : 'إنشاء حساب جديد للمحطة'}
            </h3>
            {editingUserId && (
              <button 
                onClick={cancelEdit}
                className="text-[11px] bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors font-bold"
              >
                <X className="w-3 h-3" /> إلغاء التعديل
              </button>
            )}
          </div>

          <form onSubmit={handleAddOrEditUser} className="space-y-3">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-sky-700" /> الاسم الكامل (يظهر في السجلات والتوقيعات)
              </label>
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: المهندس بلال حمدي أو المناوب عاصم"
                required
                className="bg-slate-50 border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 focus:bg-white"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-amber-700" /> اسم المستخدم للولوج (باللغة الإنجليزية)
              </label>
              <input 
                type="text" 
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="مثال: belal أو osama"
                required
                pattern="^[a-zA-Z0-9_.-]+$"
                title="يرجى كتابة أحرف إنجليزية وأرقام فقط"
                className="bg-slate-50 border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 focus:bg-white text-left font-mono"
                dir="ltr"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                <Key className="w-3.5 h-3.5 text-emerald-700" />{' '}
                {editingUserId ? 'تعيين كلمة مرور جديدة (اختياري)' : 'كلمة المرور / رمز المرور الرقمي (PIN)'}
              </label>
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editingUserId ? 'اتركه فارغاً للإبقاء على كلمة المرور الحالية' : 'مثال: 1234 أو كلمة سر قوية'}
                required={!editingUserId}
                className="bg-slate-50 border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 focus:bg-white font-mono"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                <Shield className="w-3.5 h-3.5 text-sky-700" /> مستوى الصلاحية في التطبيق
              </label>
              <div className="grid grid-cols-2 gap-2 mt-0.5">
                <button
                  type="button"
                  onClick={() => setRole('operator')}
                  className={`py-2 px-2.5 rounded-lg border text-xs font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    role === 'operator'
                      ? 'border-sky-600 bg-sky-50 text-sky-800 font-extrabold'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600'
                  }`}
                >
                  <span className="text-xs">مسؤول وردية</span>
                  <span className="text-[10px] text-slate-500 font-medium">تسجيل القراءات والمخطط</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('admin')}
                  className={`py-2 px-2.5 rounded-lg border text-xs font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    role === 'admin'
                      ? 'border-amber-600 bg-amber-50 text-amber-800 font-extrabold'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600'
                  }`}
                >
                  <span className="text-xs">مدير المحطة</span>
                  <span className="text-[10px] text-slate-500 font-medium">صلاحيات كاملة والمستخدمين</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-700">
                المحطة المختص عنها (ربط الحساب بالمحطة)
              </label>
              <select
                value={assignedStationId}
                onChange={(e) => setAssignedStationId(e.target.value)}
                className="bg-slate-50 border border-slate-300 text-slate-900 px-3 py-1.5 rounded-lg text-xs outline-none focus:border-sky-600 focus:bg-white cursor-pointer"
              >
                {stations.map(st => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className="w-full bg-sky-700 hover:bg-sky-800 text-white font-bold text-xs py-2 px-4 rounded-lg shadow-2xs transition-colors flex items-center justify-center gap-1.5 mt-1 cursor-pointer"
            >
              {editingUserId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {editingUserId ? 'حفظ تعديلات الحساب' : 'إضافة الحساب للمنظومة'}
            </button>
          </form>
        </section>

        {/* Users List Table */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
          <div className="border-b border-slate-200 pb-2.5 mb-3 flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-slate-900">قائمة حسابات التشغيل الحالية</h3>
            <span className="text-[11px] font-bold text-slate-500 tabular-nums">{users.length} حساب</span>
          </div>

          <div className="overflow-x-auto rounded-lg border-2 border-sky-900/70">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-sky-100/80 border-b-2 border-sky-800 text-sky-950 font-black">
                  <th className="py-2.5 px-3 border-l border-slate-300">الاسم بالكامل</th>
                  <th className="py-2.5 px-3 border-l border-slate-300">المحطة المختصة</th>
                  <th className="py-2.5 px-3 border-l border-slate-300">اسم المستخدم</th>
                  <th className="py-2.5 px-3 border-l border-slate-300">كلمة المرور</th>
                  <th className="py-2.5 px-3 border-l border-slate-300 text-center">الصلاحية</th>
                  <th className="py-2.5 px-3 w-16"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {users.map((user) => {
                  const isUserEditing = editingUserId === user.id;
                  const isCurrent = user.id === currentUser?.id;
                  const isSelfAndAdmin = user.role === 'admin' && user.username === 'admin' && user.id === 'default-admin';
                  const isPassVisible = !!showPasswords[user.id];
                  const userStationName = user.role === 'admin' ? 'مدير عام المنطقة' : (user.stationName || stations.find(s => s.id === (user.stationId || selectedStationId))?.name || 'المحطة الرئيسية');

                  return (
                    <tr 
                      key={user.id} 
                      className={`transition-colors hover:bg-slate-50 ${
                        isUserEditing ? 'bg-sky-50/70' : isCurrent ? 'bg-sky-50/40' : ''
                      }`}
                    >
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900">{user.name}</span>
                          {isCurrent && (
                            <span className="bg-sky-50 border border-sky-200 text-sky-800 text-[10px] px-1.5 py-0.5 rounded-md font-bold whitespace-nowrap">
                              أنت حالياً
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-3">
                        <span className="inline-flex items-center bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md text-slate-700 text-[11px] font-bold whitespace-nowrap">
                          {userStationName}
                        </span>
                      </td>

                      <td className="py-2 px-3 font-mono text-left text-slate-800" dir="ltr">
                        {user.username}
                      </td>

                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1.5">
                          {user.passwordHash ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-200 text-emerald-800 px-2 py-0.5 rounded text-[10px] font-bold">
                              <Key className="w-3 h-3" />
                              مشفر SHA-256
                            </span>
                          ) : (
                            <>
                              <span className="font-mono text-xs text-slate-800 tabular-nums">
                                {isPassVisible ? user.password : '••••••'}
                              </span>
                              <button 
                                type="button"
                                onClick={() => togglePasswordVisibility(user.id)}
                                className="text-slate-400 hover:text-slate-700 p-1 rounded hover:bg-slate-100 cursor-pointer"
                                title={isPassVisible ? "إخفاء كلمة المرور" : "عرض كلمة المرور"}
                              >
                                {isPassVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-3 text-center">
                        <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap ${
                          user.role === 'admin'
                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                            : 'bg-sky-50 border-sky-200 text-sky-800'
                        }`}>
                          {user.role === 'admin' ? 'مدير' : 'مسؤول وردية'}
                        </span>
                      </td>

                      <td className="py-2 px-3">
                        <div className="flex items-center justify-end gap-1">
                          {onOpenPermissions && (
                            <button
                              type="button"
                              onClick={() => onOpenPermissions(user.id)}
                              className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                              title="تخصيص الصلاحيات التفصيلية"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleEditClick(user)}
                            className="p-1.5 text-slate-500 hover:text-sky-700 hover:bg-sky-50 rounded-md transition-colors cursor-pointer"
                            title="تعديل الحساب"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(user.id)}
                            disabled={isCurrent || isSelfAndAdmin}
                            className={`p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors ${
                              isCurrent || isSelfAndAdmin ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                            }`}
                            title={isCurrent ? "لا يمكنك حذف حسابك الحالي" : isSelfAndAdmin ? "حساب افتراضي غير قابل للحذف" : "حذف الحساب نهائياً"}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Delete User Confirmation Modal */}
      {deleteConfirmUser && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-4 no-print" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-5 w-full max-w-sm shadow-xl text-slate-900">
            <h3 className="text-sm font-extrabold text-slate-900 mb-2">حذف حساب التشغيل</h3>
            <p className="text-slate-600 text-xs mb-4 leading-relaxed">
              هل أنت متأكد من رغبتك في حذف حساب المستخدم <span className="text-red-700 font-bold">"{deleteConfirmUser.name}"</span> نهائياً؟ لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div className="flex justify-end gap-2">
              <button 
                onClick={() => setDeleteConfirmUser(null)} 
                className="bg-white border border-slate-300 text-slate-700 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer hover:bg-slate-50 transition-colors"
              >
                إلغاء
              </button>
              <button 
                onClick={confirmDeleteUser} 
                className="bg-red-600 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer hover:bg-red-700 transition-colors"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Institutional Users Directory (No Passwords) */}
      <div id="printableUsersReport" className="hidden print:block printable-report-sheet bg-white text-slate-900 p-0" dir="rtl">
        <PrintReportLayout
          docCode="WOLS-USR-01"
          title="الدليل المؤسسي لحسابات المستخدمين والمناوبين"
          subtitle="بيان الحسابات المعتمدة وتوزيعها على المحطات وملخص صلاحيات التشغيل (سري — بدون كلمات مرور)"
          stationName={stationName || 'كافة المحطات'}
          preparedBy={currentUser?.name}
          logoUrl={logoUrl}
          classification="وثيقة أمن وحوكمة الحسابات"
        >
          <div className="border-2 border-sky-950 border-t-[3px] border-t-indigo-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-4 print-grid-cols-4 text-center tabular-nums mb-4 bg-white">
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">إجمالي الحسابات المسجلة</span>
              <span className="text-sm font-black text-sky-900">{users.length}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">حسابات الإدارة العليا</span>
              <span className="text-sm font-black text-amber-800">{users.filter(u => u.role === 'admin').length}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">حسابات مسؤولي الورديات</span>
              <span className="text-sm font-black text-emerald-800">{users.filter(u => u.role !== 'admin').length}</span>
            </div>
            <div className="p-2">
              <span className="text-[10.5px] text-sky-950 font-black block">المحطات المشمولة بالنظام</span>
              <span className="text-sm font-black text-indigo-800">{stations.length}</span>
            </div>
          </div>

          <div className="mb-4">
            <h3 className="text-[13px] font-black text-sky-950 border-b-2 border-sky-800 pb-1 mb-2">
              أولاً: بيان الحسابات المعتمدة وصلاحياتها ({users.length} حساب)
            </h3>
            <table className="w-full text-center border-collapse border-2 border-sky-950 text-[10.5px] tabular-nums bg-white">
              <thead>
                <tr className="font-black text-sky-950 border-b-2 border-sky-950">
                  <th className="p-1.5 border border-slate-400 w-8">#</th>
                  <th className="p-1.5 border border-slate-400 text-right">الاسم بالكامل</th>
                  <th className="p-1.5 border border-slate-400">اسم المستخدم</th>
                  <th className="p-1.5 border border-slate-400">المستوى الوظيفي</th>
                  <th className="p-1.5 border border-slate-400">المحطة المختصة</th>
                  <th className="p-1.5 border border-slate-400">نطاق الشاشات</th>
                  <th className="p-1.5 border border-slate-400">نطاق العمليات</th>
                  <th className="p-1.5 border border-slate-400">تاريخ الإنشاء</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u, idx) => {
                  const uPerms = resolveUserPermissions(u);
                  const uCounts = countEnabledPermissions(uPerms);
                  const uStation =
                    u.role === 'admin'
                      ? 'مدير عام المنطقة'
                      : u.stationName || stations.find(s => s.id === (u.stationId || selectedStationId))?.name || 'المحطة الرئيسية';
                  return (
                    <tr key={`print-user-${u.id}`}>
                      <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-700">{idx + 1}</td>
                      <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{u.name}</td>
                      <td className="p-1.5 border border-slate-400 font-mono text-indigo-900 font-extrabold" dir="ltr">{u.username}</td>
                      <td className={`p-1.5 border border-slate-400 font-extrabold ${u.role === 'admin' ? 'text-amber-800' : 'text-sky-900'}`}>
                        {u.role === 'admin' ? 'مدير النظام' : 'مسؤول وردية'}
                      </td>
                      <td className="p-1.5 border border-slate-400 font-bold text-emerald-900">{uStation}</td>
                      <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-900">{uCounts.tabsEnabled} / {uCounts.tabsTotal}</td>
                      <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-purple-800">{uCounts.actionsEnabled} / {uCounts.actionsTotal}</td>
                      <td className="p-1.5 border border-slate-400 font-mono font-semibold text-slate-700">
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString('ar-EG') : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <PrintReportSignatures
            preparedBy={currentUser?.name}
            roles={[
              'معد بيان الحسابات',
              'مسؤول أمن المعلومات',
              'مدير إدارة التشغيل',
              'اعتماد الإدارة العليا',
            ]}
          />
        </PrintReportLayout>
      </div>
    </div>
  );
}
