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
  UserPlus
} from 'lucide-react';
import { 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc 
} from 'firebase/firestore';
import { db } from '../firebase';
import { AppUser } from '../types';

interface UsersTabProps {
  selectedStationId: string;
  users: AppUser[];
  currentUser: AppUser | null;
  setErrorMessage: (msg: string) => void;
}

export function UsersTab({ 
  selectedStationId, 
  users, 
  currentUser, 
  setErrorMessage 
}: UsersTabProps) {
  // Form state
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'operator'>('operator');
  
  // Editing state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  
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
    if (!name.trim() || !username.trim() || !password.trim()) {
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

      if (editingUserId) {
        // Edit existing user
        const userRef = doc(db, 'stations', selectedStationId, 'users', editingUserId);
        await updateDoc(userRef, {
          name: name.trim(),
          username: cleanUsername,
          password: password.trim(),
          role: role
        });
        setEditingUserId(null);
      } else {
        // Add new user
        const newId = Math.random().toString(36).slice(2, 10);
        const userRef = doc(db, 'stations', selectedStationId, 'users', newId);
        await setDoc(userRef, {
          id: newId,
          name: name.trim(),
          username: cleanUsername,
          password: password.trim(),
          role: role,
          createdAt: Date.now()
        });
      }

      // Reset form
      setName('');
      setUsername('');
      setPassword('');
      setRole('operator');
    } catch (err: any) {
      console.error("Error saving user:", err);
      setErrorMessage(`حدث خطأ أثناء حفظ الحساب: ${err.message || err}`);
    }
  };

  const handleEditClick = (user: AppUser) => {
    setEditingUserId(user.id);
    setName(user.name);
    setUsername(user.username);
    setPassword(user.password || '');
    setRole(user.role);
  };

  const handleDeleteUser = async (userId: string) => {
    if (userId === currentUser?.id) {
      setErrorMessage('لا يمكنك حذف حسابك الحالي أثناء تسجيل الدخول.');
      return;
    }

    const userToDelete = users.find(u => u.id === userId);
    if (userToDelete?.username === 'admin' && userToDelete?.id === 'default-admin') {
      setErrorMessage('لا يمكن حذف حساب مدير النظام الافتراضي الرئيسي.');
      return;
    }

    if (!window.confirm('هل أنت متأكد من رغبتك في حذف هذا الحساب نهائياً؟')) {
      return;
    }

    try {
      await deleteDoc(doc(db, 'stations', selectedStationId, 'users', userId));
    } catch (err: any) {
      console.error("Error deleting user:", err);
      setErrorMessage(`حدث خطأ أثناء حذف الحساب: ${err.message || err}`);
    }
  };

  const cancelEdit = () => {
    setEditingUserId(null);
    setName('');
    setUsername('');
    setPassword('');
    setRole('operator');
  };

  return (
    <div className="space-y-8 no-print" dir="rtl">
      {/* Intro section */}
      <section className="bg-panel border border-border-custom rounded-2xl p-6 relative overflow-hidden shadow-lg">
        <div className="absolute top-0 right-0 w-32 h-32 bg-brand-cyan/5 rounded-full blur-3xl -mr-10 -mt-10"></div>
        <div className="flex items-start gap-4 relative">
          <div className="w-12 h-12 rounded-xl bg-brand-cyan/10 border border-brand-cyan/20 flex items-center justify-center text-brand-cyan shrink-0">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-black text-text-main">👥 إدارة حسابات المستخدمين والمناوبين</h2>
            <p className="text-text-dim text-xs mt-1.5 leading-relaxed">
              هنا يمكنك إضافة وإدارة الحسابات المسموح لها بالدخول للمحطة الحالية. لكل حساب كلمة مرور وصلاحية محددة. 
              المدير (الأدمن) يمكنه تعديل كافة البيانات وإضافة طلمبات أو محطات، بينما المشغل (المناوب) يقوم بتسجيل الورديات ومتابعة الحالة فقط.
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* User Form */}
        <section className="lg:col-span-5 bg-panel-alt/40 border border-border-custom/80 rounded-2xl p-6 h-fit">
          <div className="border-b border-border-custom/50 pb-4 mb-5 flex items-center justify-between">
            <h3 className="text-sm font-black text-text-main flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-brand-cyan" />
              {editingUserId ? 'تعديل بيانات حساب قائم' : 'إنشاء حساب جديد للمحطة'}
            </h3>
            {editingUserId && (
              <button 
                onClick={cancelEdit}
                className="text-[10px] bg-red-950/40 hover:bg-red-950/70 text-red-400 border border-red-500/30 px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-all"
              >
                <X className="w-3 h-3" /> إلغاء التعديل
              </button>
            )}
          </div>

          <form onSubmit={handleAddOrEditUser} className="space-y-4">
            {/* Display Name */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-text-dim flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-brand-cyan" /> الاسم الكامل (يظهر في السجلات والتوقيعات)
              </label>
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: المهندس بلال حمدي أو المناوب عاصم"
                required
                className="bg-panel border border-border-custom text-text-main px-3 py-2.5 rounded-lg text-sm outline-none focus:border-brand-cyan/60"
              />
            </div>

            {/* Username */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-text-dim flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-brand-amber" /> اسم المستخدم للولوج (باللغة الإنجليزية)
              </label>
              <input 
                type="text" 
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="مثال: belal أو osama"
                required
                pattern="^[a-zA-Z0-9_.-]+$"
                title="يرجى كتابة أحرف إنجليزية وأرقام فقط"
                className="bg-panel border border-border-custom text-text-main px-3 py-2.5 rounded-lg text-sm outline-none focus:border-brand-cyan/60 text-left font-mono"
                dir="ltr"
              />
            </div>

            {/* Password */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-text-dim flex items-center gap-1">
                <Key className="w-3.5 h-3.5 text-brand-green" /> كلمة المرور / رمز المرور الرقمي (PIN)
              </label>
              <input 
                type="text" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="مثال: 1234 أو كلمة سر قوية"
                required
                className="bg-panel border border-border-custom text-text-main px-3 py-2.5 rounded-lg text-sm outline-none focus:border-brand-cyan/60 font-mono"
              />
            </div>

            {/* Privilege Level */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-text-dim flex items-center gap-1">
                <Shield className="w-3.5 h-3.5 text-indigo-400" /> مستوى الصلاحية في التطبيق
              </label>
              <div className="grid grid-cols-2 gap-3 mt-1">
                <button
                  type="button"
                  onClick={() => setRole('operator')}
                  className={`py-3 px-4 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                    role === 'operator'
                      ? 'border-brand-cyan/50 bg-brand-cyan/10 text-brand-cyan font-black'
                      : 'border-border-custom bg-panel hover:bg-panel-alt/60 text-text-dim'
                  }`}
                >
                  <span className="text-sm">⚙️ مسؤول وردية</span>
                  <span className="text-[10px] text-text-dim font-medium">تسجيل القراءات والمخطط والملاحظات</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('admin')}
                  className={`py-3 px-4 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                    role === 'admin'
                      ? 'border-brand-amber/50 bg-brand-amber/10 text-brand-amber font-black'
                      : 'border-border-custom bg-panel hover:bg-panel-alt/60 text-text-dim'
                  }`}
                >
                  <span className="text-sm">🔑 مدير المحطة</span>
                  <span className="text-[10px] text-text-dim font-medium">صلاحيات كاملة + إدارة المستخدمين</span>
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              className="w-full bg-brand-cyan text-[#0d2530] font-black text-sm py-3 px-4 rounded-xl shadow-lg hover:brightness-110 active:scale-[0.99] transition-all flex items-center justify-center gap-1.5 mt-2 cursor-pointer"
            >
              {editingUserId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {editingUserId ? 'حفظ تعديلات الحساب' : 'إضافة الحساب للمنظومة'}
            </button>
          </form>
        </section>

        {/* Users List Table */}
        <section className="lg:col-span-7 bg-panel/30 border border-border-custom rounded-2xl p-6">
          <div className="border-b border-border-custom/50 pb-4 mb-5">
            <h3 className="text-sm font-black text-text-main">👥 قائمة حسابات التشغيل الحالية ({users.length})</h3>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border-custom/60 bg-panel shadow-md">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-panel-alt/80 border-b border-border-custom/80 text-text-dim font-bold">
                  <th className="py-3 px-4">الاسم بالكامل</th>
                  <th className="py-3 px-4">اسم المستخدم</th>
                  <th className="py-3 px-4">كلمة المرور</th>
                  <th className="py-3 px-4 text-center">الصلاحية</th>
                  <th className="py-3 px-4 w-20"></th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isUserEditing = editingUserId === user.id;
                  const isCurrent = user.id === currentUser?.id;
                  const isSelfAndAdmin = user.role === 'admin' && user.username === 'admin' && user.id === 'default-admin';
                  const isPassVisible = !!showPasswords[user.id];

                  return (
                    <tr 
                      key={user.id} 
                      className={`border-b border-border-custom/30 last:border-none transition-colors hover:bg-panel-alt/20 ${
                        isUserEditing ? 'bg-brand-cyan/5' : ''
                      } ${isCurrent ? 'bg-indigo-950/10' : ''}`}
                    >
                      {/* Name */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-text-main flex items-center gap-1.5">
                            {user.name}
                            {isCurrent && (
                              <span className="bg-indigo-500/10 border border-indigo-400/20 text-indigo-300 text-[9px] px-1.5 py-0.5 rounded-full font-black">
                                أنت حالياً
                              </span>
                            )}
                          </span>
                        </div>
                      </td>

                      {/* Username */}
                      <td className="py-3.5 px-4 font-mono text-left" dir="ltr">
                        {user.username}
                      </td>

                      {/* Password */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-text-main">
                            {isPassVisible ? user.password : '••••••'}
                          </span>
                          <button 
                            type="button"
                            onClick={() => togglePasswordVisibility(user.id)}
                            className="text-text-dim hover:text-text-main p-1 rounded hover:bg-black/20"
                            title={isPassVisible ? "إخفاء كلمة المرور" : "عرض كلمة المرور"}
                          >
                            {isPassVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>

                      {/* Role Badge */}
                      <td className="py-3.5 px-4 text-center">
                        <span className={`inline-block text-[10px] font-black px-2.5 py-1 rounded-full ${
                          user.role === 'admin'
                            ? 'bg-brand-amber/15 border border-brand-amber/30 text-brand-amber'
                            : 'bg-brand-cyan/15 border border-brand-cyan/30 text-brand-cyan'
                        }`}>
                          {user.role === 'admin' ? '🔑 مدير' : '⚙️ مسؤول وردية'}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditClick(user)}
                            className="p-1.5 text-text-dim hover:text-brand-cyan hover:bg-brand-cyan/15 rounded-lg transition-all"
                            title="تعديل الحساب"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(user.id)}
                            disabled={isCurrent || isSelfAndAdmin}
                            className={`p-1.5 text-text-dim hover:text-brand-red hover:bg-brand-red/15 rounded-lg transition-all ${
                              isCurrent || isSelfAndAdmin ? 'opacity-30 cursor-not-allowed' : ''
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
    </div>
  );
}
