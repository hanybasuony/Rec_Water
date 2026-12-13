import React, { useState, useEffect } from 'react';
import {
  Shield,
  User,
  MapPin,
  Lock,
  Check,
  ChevronDown,
  LogOut,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { Station, AppUser, CloudUserProfile } from '../types';
import { BrandMark } from './BrandMark';
import { verifyUserPassword } from '../lib/crypto';

interface LoginScreenProps {
  selectedStationId: string;
  setSelectedStationId: (id: string) => void;
  stations: Station[];
  users: AppUser[];
  onLogin: (user: AppUser) => void;
  setErrorMessage: (msg: string) => void;
  logoUrl: string;
  authReady: boolean;
  firebaseUser: FirebaseUser | null;
  cloudProfile: CloudUserProfile | null;
  isFirebaseAdmin: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
}

export function LoginScreen({
  selectedStationId,
  setSelectedStationId,
  stations,
  users,
  onLogin,
  setErrorMessage,
  logoUrl,
  authReady,
  firebaseUser,
  cloudProfile,
  isFirebaseAdmin,
  onGoogleSignIn,
  onGoogleSignOut,
}: LoginScreenProps) {
  const [adminUsername, setAdminUsername] = useState<string>('admin');
  const [password, setPassword] = useState<string>('');
  const [showStationDropdown, setShowStationDropdown] = useState<boolean>(false);
  const [showUserDropdown, setShowUserDropdown] = useState<boolean>(false);
  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [manualMode, setManualMode] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);

  useEffect(() => {
    const defAdmin = users.find((u) => u.id === 'default-admin');
    if (defAdmin) {
      setSelectedUser(defAdmin);
      setAdminUsername(defAdmin.username);
    } else if (users.length > 0) {
      setSelectedUser(users[0]);
      setAdminUsername(users[0].username);
    } else {
      setSelectedUser(null);
      setAdminUsername('');
    }
    setPassword('');
  }, [selectedStationId, users]);

  const activeStation = stations.find((s) => s.id === selectedStationId) || stations[0];

  const handleGoogleConnect = async () => {
    setErrorMessage('');
    setAuthBusy(true);
    try {
      await onGoogleSignIn();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDirectCloudLogin = () => {
    if (!firebaseUser) return;
    setErrorMessage('');
    const targetStationId = isFirebaseAdmin
      ? selectedStationId
      : cloudProfile?.assignedStationId || selectedStationId || 'main-station';
    const stObj = stations.find((s) => s.id === targetStationId) || activeStation;

    const loggedUser: AppUser = {
      id: isFirebaseAdmin ? 'default-admin' : firebaseUser.uid,
      username: firebaseUser.email?.split('@')[0] || 'operator',
      name: isFirebaseAdmin
        ? 'مدير عام المنطقة'
        : cloudProfile?.displayName || firebaseUser.displayName || 'مشغل محطة',
      role: isFirebaseAdmin ? 'admin' : cloudProfile?.role || 'operator',
      createdAt: Date.now(),
      stationId: targetStationId,
      stationName: isFirebaseAdmin ? 'مدير عام المنطقة' : stObj?.name || 'المحطة الرئيسية',
      permissions: cloudProfile?.permissions,
    };
    onLogin(loggedUser);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanUsername = adminUsername.trim().toLowerCase();
    const foundUser = users.find(
      (u) =>
        u.username.toLowerCase() === cleanUsername &&
        (u.role === 'admin' || u.stationId === selectedStationId)
    );

    if (foundUser) {
      const isValid = await verifyUserPassword(password, foundUser);
      if (isValid) {
        const loggedInUser: AppUser = {
          ...foundUser,
          stationId: foundUser.stationId || selectedStationId,
          stationName: foundUser.stationName || activeStation?.name || 'المحطة الحالية',
        };
        onLogin(loggedInUser);
      } else {
        setErrorMessage('كلمة المرور غير صحيحة.');
      }
    } else {
      setErrorMessage('اسم المستخدم غير موجود أو لا ينتمي لهذه المحطة.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col justify-between p-4 md:p-6" dir="rtl">
      <header className="w-full max-w-md mx-auto flex items-center justify-center py-2">
        <BrandMark variant="login" logoUrl={logoUrl} />
      </header>

      <main className="w-full max-w-md mx-auto my-auto py-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 shadow-sm relative overflow-hidden">
          <div className="text-center mb-5 pb-3 border-b border-slate-100">
            <h1 className="text-lg font-extrabold text-slate-900">بوابة الدخول السحابية الآمنة</h1>
            <p className="text-slate-500 text-xs mt-1 leading-relaxed">
              توثيق الاتصال بقاعدة البيانات وحماية بيانات المستخدمين وسجلات التشغيل.
            </p>
          </div>

          {!authReady ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-600 text-xs font-bold">
              <Loader2 className="w-6 h-6 text-sky-700 animate-spin" />
              <span>جاري التحقق من حالة الجلسة السحابية...</span>
            </div>
          ) : !firebaseUser ? (
            <div className="space-y-4">
              <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3.5 text-xs text-slate-700 space-y-1.5">
                <div className="flex items-center gap-2 font-extrabold text-sky-900">
                  <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
                  <span>اتصال محمي بقواعد أمان Firestore</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  يرجى تسجيل الدخول بحساب Google المعتمد للوصول الآمن إلى محطات المياه وإدارة الحسابات والتقارير.
                </p>
              </div>

              <button
                type="button"
                onClick={handleGoogleConnect}
                disabled={authBusy}
                className="w-full bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white font-bold text-xs py-3 px-4 rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {authBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Shield className="w-4 h-4 shrink-0" />
                )}
                <span>{authBusy ? 'جاري فتح نافذة التوثيق...' : 'تسجيل الدخول الآمن عبر Google'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Verified Cloud Session Strip */}
              <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="truncate">{firebaseUser.displayName || 'حساب موثق'}</span>
                  </div>
                  <p className="text-[11px] text-emerald-800 font-mono truncate" dir="ltr">
                    {firebaseUser.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onGoogleSignOut}
                  className="bg-white hover:bg-red-50 text-slate-700 hover:text-red-700 border border-emerald-200 hover:border-red-200 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                  title="تغيير حساب Google"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  تبديل
                </button>
              </div>

              {/* 1-Click Direct Access for Authenticated User */}
              <button
                type="button"
                onClick={handleDirectCloudLogin}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs py-2.5 px-4 rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>
                  {isFirebaseAdmin
                    ? 'الدخول مباشرة بصلاحية مدير عام المنطقة'
                    : `الدخول إلى ${activeStation?.name || 'المحطة المخصصة'}`}
                </span>
              </button>

              {isFirebaseAdmin && (
                <form onSubmit={handleSubmit} className="space-y-3.5 pt-3 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-500 text-center">
                    أو اختيار محطة وحساب تشغيل محدد:
                  </div>

                  {/* 1. Station Selector */}
                  <div className="space-y-1 relative">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600" /> المحطة المستهدفة بالتشغيل
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowStationDropdown(!showStationDropdown)}
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none flex items-center justify-between font-bold cursor-pointer hover:border-emerald-500 transition-colors"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                        {activeStation?.name || 'جاري تحميل المحطة...'}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0 ${
                          showStationDropdown ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {showStationDropdown && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden py-1 max-h-[180px] overflow-y-auto">
                        {stations.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => {
                              setSelectedStationId(st.id);
                              localStorage.setItem('selectedStationId', st.id);
                              setShowStationDropdown(false);
                            }}
                            className={`w-full px-3 py-2 text-right flex items-center justify-between text-xs transition-colors cursor-pointer ${
                              selectedStationId === st.id
                                ? 'bg-emerald-50 text-emerald-800 font-bold'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="font-semibold">{st.name}</span>
                            {selectedStationId === st.id && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 2. Credentials / User Selector */}
                  <div className="space-y-1 relative">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-sky-600" />{' '}
                        {manualMode ? 'اسم المستخدم (كتابة يدوية)' : 'اسم المستخدم (اختر من القائمة)'}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setManualMode(!manualMode);
                          setShowUserDropdown(false);
                          if (!manualMode) {
                            setAdminUsername('');
                          } else {
                            const defAdmin = users.find((u) => u.id === 'default-admin');
                            if (defAdmin) {
                              setSelectedUser(defAdmin);
                              setAdminUsername(defAdmin.username);
                            } else if (users.length > 0) {
                              setSelectedUser(users[0]);
                              setAdminUsername(users[0].username);
                            }
                          }
                        }}
                        className="text-[11px] text-sky-700 hover:underline font-bold transition-colors cursor-pointer"
                      >
                        {manualMode ? 'اختيار من القائمة' : 'إدخال يدوي'}
                      </button>
                    </div>

                    {!manualMode ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowUserDropdown(!showUserDropdown)}
                          className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none flex items-center justify-between font-bold cursor-pointer hover:border-sky-500 transition-colors"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span>
                              {selectedUser
                                ? `${selectedUser.name} (${selectedUser.username})`
                                : 'اختر الحساب المستهدف...'}
                            </span>
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0 ${
                              showUserDropdown ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {showUserDropdown && (
                          <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden py-1 max-h-[180px] overflow-y-auto">
                            {users.map((u) => (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => {
                                  setSelectedUser(u);
                                  setAdminUsername(u.username);
                                  setShowUserDropdown(false);
                                }}
                                className={`w-full px-3 py-2 text-right flex items-center justify-between text-xs transition-colors cursor-pointer ${
                                  selectedUser?.id === u.id
                                    ? 'bg-sky-50 text-sky-800 font-bold'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="font-semibold">
                                  {u.name} ({u.username})
                                </span>
                                {selectedUser?.id === u.id && <Check className="w-3.5 h-3.5 text-sky-600" />}
                              </button>
                            ))}
                            {users.length === 0 && (
                              <div className="px-3 py-2 text-slate-500 text-xs text-center">
                                لا توجد حسابات مسجلة للمحطة الحالية
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <input
                        type="text"
                        value={adminUsername}
                        onChange={(e) => setAdminUsername(e.target.value)}
                        placeholder="مثال: admin أو operator_station"
                        required
                        className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none focus:border-sky-600 font-mono text-left font-bold"
                        dir="ltr"
                      />
                    )}
                  </div>

                  {/* Password input */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-emerald-600" /> كلمة المرور / رمز المرور الرقمي (PIN)
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="أدخل كلمة المرور"
                      required
                      className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-xs outline-none focus:border-sky-600 font-mono text-center tracking-widest font-bold"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-sky-700 hover:bg-sky-800 text-white font-bold text-xs py-2.5 px-4 rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer mt-2"
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    دخول بالحساب المحدد
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="w-full text-center text-[11px] text-slate-500 py-2 leading-relaxed">
        <p>© ٢٠٢٦ الشركة القابضة لمياه الشرب والصرف الصحي - قطاع تكنولوجيا المعلومات</p>
        <p className="font-bold text-sky-700 mt-0.5">برمجة وتطوير مهندس هاني البسيوني</p>
      </footer>
    </div>
  );
}
