import React, { useState, useEffect } from 'react';
import {
  Shield,
  User,
  MapPin,
  Lock,
  Check,
  ChevronDown,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { Station, AppUser } from '../types';
import { BrandMark } from './BrandMark';
import { verifyUserPassword } from '../lib/crypto';

interface LoginScreenProps {
  selectedStationId: string;
  setSelectedStationId: (id: string) => void;
  stations: Station[];
  users: AppUser[];
  stationsLoaded: boolean;
  onLogin: (user: AppUser) => void;
  setErrorMessage: (msg: string) => void;
  logoUrl: string;
}

export function LoginScreen({
  selectedStationId,
  setSelectedStationId,
  stations,
  users,
  stationsLoaded,
  onLogin,
  setErrorMessage,
  logoUrl,
}: LoginScreenProps) {
  const [adminUsername, setAdminUsername] = useState<string>('admin');
  const [password, setPassword] = useState<string>('');
  const [showStationDropdown, setShowStationDropdown] = useState<boolean>(false);
  const [showUserDropdown, setShowUserDropdown] = useState<boolean>(false);
  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [manualMode, setManualMode] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSubmitting(true);

    try {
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
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-100 text-slate-900 flex flex-col justify-between p-3 sm:p-4 md:p-6 pb-safe" dir="rtl">
      <header className="w-full max-w-md mx-auto flex items-center justify-center py-2">
        <BrandMark variant="login" logoUrl={logoUrl} />
      </header>

      <main className="w-full max-w-md mx-auto my-auto py-3 sm:py-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm relative overflow-hidden">
          <div className="text-center mb-4 sm:mb-5 pb-3 border-b border-slate-100">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900">بوابة تسجيل الدخول الآمنة</h1>
            <p className="text-slate-500 text-xs mt-1 leading-relaxed">
              الاتصال المباشر بقاعدة بيانات المحطات وإدارة سجلات التشغيل والورديات.
            </p>
          </div>

          {!stationsLoaded ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-600 text-xs font-bold">
              <Loader2 className="w-6 h-6 text-sky-700 animate-spin" />
              <span>جاري الاتصال بقاعدة البيانات وتحميل المحطات...</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="bg-sky-50/70 border border-sky-200 rounded-xl px-3.5 py-2.5 text-[11px] text-sky-900 flex items-center gap-2 font-bold">
                <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
                <span>اتصال مباشر محمي بتشفير كلمات المرور (SHA-256) وقواعد الصلاحيات.</span>
              </div>

              {/* 1. Station Selector */}
              <div className="space-y-1.5 relative">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" /> المحطة المستهدفة بالتشغيل
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setShowStationDropdown(!showStationDropdown);
                    setShowUserDropdown(false);
                  }}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2.5 rounded-xl text-sm sm:text-xs outline-none flex items-center justify-between font-bold cursor-pointer hover:border-emerald-500 transition-colors"
                >
                  <span className="flex items-center gap-2 truncate">
                    <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                    <span className="truncate">{activeStation?.name || 'جاري تحميل المحطة...'}</span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0 ${
                      showStationDropdown ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showStationDropdown && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden py-1 max-h-[210px] overflow-y-auto">
                    {stations.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setSelectedStationId(st.id);
                          localStorage.setItem('selectedStationId', st.id);
                          setShowStationDropdown(false);
                        }}
                        className={`w-full min-h-[44px] px-3 py-2.5 text-right flex items-center justify-between text-sm sm:text-xs transition-colors cursor-pointer ${
                          selectedStationId === st.id
                            ? 'bg-emerald-50 text-emerald-800 font-bold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-semibold truncate">{st.name}</span>
                        {selectedStationId === st.id && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Credentials / User Selector */}
              <div className="space-y-1.5 relative">
                <div className="flex justify-between items-center gap-2">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-sky-600" />{' '}
                    {manualMode ? 'اسم المستخدم (يدوي)' : 'اسم المستخدم'}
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
                    className="text-xs sm:text-[11px] text-sky-700 hover:underline font-bold transition-colors cursor-pointer py-1 px-1.5"
                  >
                    {manualMode ? 'اختيار من القائمة' : 'إدخال يدوي'}
                  </button>
                </div>

                {!manualMode ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowUserDropdown(!showUserDropdown);
                        setShowStationDropdown(false);
                      }}
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2.5 rounded-xl text-sm sm:text-xs outline-none flex items-center justify-between font-bold cursor-pointer hover:border-sky-500 transition-colors"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="truncate">
                          {selectedUser
                            ? `${selectedUser.name} (${selectedUser.username})`
                            : 'جاري تحميل الحسابات...'}
                        </span>
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0 ${
                          showUserDropdown ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {showUserDropdown && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden py-1 max-h-[210px] overflow-y-auto">
                        {users.map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setSelectedUser(u);
                              setAdminUsername(u.username);
                              setShowUserDropdown(false);
                            }}
                            className={`w-full min-h-[44px] px-3 py-2.5 text-right flex items-center justify-between text-sm sm:text-xs transition-colors cursor-pointer ${
                              selectedUser?.id === u.id
                                ? 'bg-sky-50 text-sky-800 font-bold'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="font-semibold truncate">
                              {u.name} ({u.username})
                            </span>
                            {selectedUser?.id === u.id && <Check className="w-4 h-4 text-sky-600 shrink-0" />}
                          </button>
                        ))}
                        {users.length === 0 && (
                          <div className="px-3 py-3 text-slate-500 text-xs text-center">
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
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2.5 rounded-xl text-sm sm:text-xs outline-none focus:border-sky-600 font-mono text-left font-bold"
                    dir="ltr"
                  />
                )}
              </div>

              {/* 3. Password input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-600" /> كلمة المرور / رمز المرور الرقمي (PIN)
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="أدخل كلمة المرور"
                  required
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2.5 rounded-xl text-base sm:text-xs outline-none focus:border-sky-600 font-mono text-center tracking-widest font-bold"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || users.length === 0}
                className="w-full min-h-[46px] bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white font-bold text-sm sm:text-xs py-3 px-4 rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer mt-2"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Shield className="w-4 h-4 shrink-0" />
                )}
                <span>تسجيل الدخول إلى النظام</span>
              </button>
            </form>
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
