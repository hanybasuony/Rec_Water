import React, { useState, useEffect } from 'react';
import { 
  Shield, 
  User, 
  Key, 
  MapPin, 
  Settings, 
  Lock, 
  Check, 
  ChevronDown 
} from 'lucide-react';
import { Station, AppUser } from '../types';

interface LoginScreenProps {
  selectedStationId: string;
  setSelectedStationId: (id: string) => void;
  stations: Station[];
  users: AppUser[];
  onLogin: (user: AppUser) => void;
  setErrorMessage: (msg: string) => void;
  logoUrl: string;
}

export function LoginScreen({
  selectedStationId,
  setSelectedStationId,
  stations,
  users,
  onLogin,
  setErrorMessage,
  logoUrl
}: LoginScreenProps) {
  const [adminUsername, setAdminUsername] = useState<string>('admin');
  const [password, setPassword] = useState<string>('');
  const [showStationDropdown, setShowStationDropdown] = useState<boolean>(false);
  const [showUserDropdown, setShowUserDropdown] = useState<boolean>(false);
  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [manualMode, setManualMode] = useState<boolean>(false);

  // Automatically select the default admin or first user when station or users update
  useEffect(() => {
    const defAdmin = users.find(u => u.id === 'default-admin');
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanUsername = adminUsername.trim().toLowerCase();
    const foundUser = users.find(u => 
      u.username.toLowerCase() === cleanUsername &&
      (u.role === 'admin' || u.stationId === selectedStationId)
    );

    if (foundUser) {
      if (foundUser.password === password) {
        const loggedInUser: AppUser = {
          ...foundUser,
          stationId: foundUser.stationId || selectedStationId,
          stationName: foundUser.stationName || activeStation?.name || 'المحطة الحالية'
        };
        onLogin(loggedInUser);
      } else {
        setErrorMessage('كلمة المرور غير صحيحة.');
      }
    } else {
      setErrorMessage('اسم المستخدم غير موجود أو لا ينتمي لهذه المحطة.');
    }
  };

  const activeStation = stations.find(s => s.id === selectedStationId) || stations[0];

  return (
    <div className="min-h-screen bg-[#0d1216] text-text-main flex flex-col justify-between p-4 md:p-8" dir="rtl">
      {/* Decorative background gradients */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none select-none z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-brand-cyan/5 blur-[120px]"></div>
        <div className="absolute bottom-[-15%] right-[-10%] w-[60%] h-[60%] rounded-full bg-brand-amber/5 blur-[150px]"></div>
      </div>

      {/* Top logo & corporate header */}
      <header className="w-full max-w-lg mx-auto flex items-center justify-between z-10 py-2">
        <div className="flex items-center gap-3">
          <div className="w-[48px] h-[48px] rounded-full overflow-hidden bg-panel/30 border border-brand-cyan/30 p-0.5 flex items-center justify-center shadow-lg">
            <img src={logoUrl} alt="Logo" className="w-full h-full object-cover rounded-full" referrerPolicy="no-referrer" />
          </div>
          <div className="text-right">
            <span className="text-[10px] font-black text-brand-cyan tracking-wider block uppercase">الشركة القابضة لمياه الشرب والصرف الصحي</span>
            <span className="text-[12px] font-extrabold text-text-dim block">منظومة المراقبة والتشغيل الرقمية</span>
          </div>
        </div>
      </header>

      {/* Main Login Card */}
      <main className="w-full max-w-md mx-auto my-auto z-10 py-6">
        <div className="bg-panel border border-border-custom rounded-2xl p-6 md:p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-brand-cyan via-indigo-500 to-brand-amber"></div>

          <div className="text-center mb-6">
            <h1 className="text-xl font-black text-text-main">بوابة تسجيل الدخول</h1>
            <p className="text-text-dim text-xs mt-1.5 leading-relaxed">
              يرجى اختيار المحطة ومستوى الصلاحية للولوج إلى لوحة التحكم والمؤشرات.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* 1. Station Selector */}
            <div className="space-y-1.5 relative">
              <label className="text-xs font-bold text-text-dim flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-brand-cyan" /> المحطة المستهدفة بالتشغيل
              </label>
              
              <button
                type="button"
                onClick={() => setShowStationDropdown(!showStationDropdown)}
                className="w-full bg-panel-alt border border-border-custom text-text-main px-4 py-3 rounded-xl text-sm outline-none flex items-center justify-between font-bold cursor-pointer hover:border-brand-cyan/60 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <span className="text-brand-cyan">📍</span>
                  {activeStation?.name || 'جاري تحميل المحطة...'}
                </span>
                <ChevronDown className={`w-4 h-4 text-text-dim transition-transform duration-200 ${showStationDropdown ? 'rotate-180' : ''}`} />
              </button>

              {showStationDropdown && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#1a2027] border border-border-custom rounded-xl shadow-2xl z-50 overflow-hidden py-1 max-h-[180px] overflow-y-auto">
                  {stations.map(st => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setSelectedStationId(st.id);
                        localStorage.setItem('selectedStationId', st.id);
                        setShowStationDropdown(false);
                      }}
                      className={`w-full px-4 py-3 text-right flex items-center justify-between text-xs transition-colors cursor-pointer ${
                        selectedStationId === st.id 
                          ? 'bg-brand-cyan/10 text-brand-cyan font-bold' 
                          : 'text-text-main hover:bg-[#232a33]'
                      }`}
                    >
                      <span className="font-bold">{st.name}</span>
                      {selectedStationId === st.id && <Check className="w-4 h-4 text-brand-cyan" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Credentials / User Selector */}
            <div className="space-y-1.5 relative">
              <div className="flex justify-between items-center">
                <label className="text-xs font-bold text-text-dim flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-brand-amber" /> {manualMode ? 'اسم المستخدم (كتابة يدوية)' : 'اسم المستخدم (اختر من القائمة)'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setManualMode(!manualMode);
                    setShowUserDropdown(false);
                    if (!manualMode) {
                      setAdminUsername('');
                    } else {
                      const defAdmin = users.find(u => u.id === 'default-admin');
                      if (defAdmin) {
                        setSelectedUser(defAdmin);
                        setAdminUsername(defAdmin.username);
                      } else if (users.length > 0) {
                        setSelectedUser(users[0]);
                        setAdminUsername(users[0].username);
                      }
                    }
                  }}
                  className="text-[10px] text-brand-cyan hover:underline font-bold transition-colors cursor-pointer"
                >
                  {manualMode ? '⚙️ اختيار من القائمة' : '✏️ إدخال يدوي'}
                </button>
              </div>

              {!manualMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowUserDropdown(!showUserDropdown)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main px-4 py-3 rounded-xl text-sm outline-none flex items-center justify-between font-bold cursor-pointer hover:border-brand-cyan/60 transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <span className="text-brand-amber">
                        {selectedUser?.role === 'admin' ? '🔑' : '👤'}
                      </span>
                      <span>
                        {selectedUser 
                          ? `${selectedUser.name} (${selectedUser.username})` 
                          : 'اختر الحساب المستهدف...'}
                      </span>
                    </span>
                    <ChevronDown className={`w-4 h-4 text-text-dim transition-transform duration-200 ${showUserDropdown ? 'rotate-180' : ''}`} />
                  </button>

                  {showUserDropdown && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#1a2027] border border-border-custom rounded-xl shadow-2xl z-50 overflow-hidden py-1 max-h-[180px] overflow-y-auto">
                      {users.map(u => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setSelectedUser(u);
                            setAdminUsername(u.username);
                            setShowUserDropdown(false);
                          }}
                          className={`w-full px-4 py-3 text-right flex items-center justify-between text-xs transition-colors cursor-pointer ${
                            selectedUser?.id === u.id 
                              ? 'bg-brand-amber/10 text-brand-amber font-bold' 
                              : 'text-text-main hover:bg-[#232a33]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span>{u.role === 'admin' ? '🔑' : '👤'}</span>
                            <span className="font-bold">{u.name} ({u.username})</span>
                          </span>
                          {selectedUser?.id === u.id && <Check className="w-4 h-4 text-brand-amber" />}
                        </button>
                      ))}
                      {users.length === 0 && (
                        <div className="px-4 py-3 text-text-dim text-xs text-center">لا توجد حسابات مسجلة للمحطة الحالية</div>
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
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-4 py-3 rounded-xl text-sm outline-none focus:border-brand-cyan/60 font-mono text-left font-bold"
                  dir="ltr"
                />
              )}
            </div>

            {/* Password input */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-text-dim flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-brand-green" /> كلمة المرور / رمز المرور الرقمي (PIN)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="أدخل كلمة المرور"
                required
                className="w-full bg-panel-alt border border-border-custom text-text-main px-4 py-3 rounded-xl text-sm outline-none focus:border-brand-cyan/60 font-mono text-center tracking-widest font-black"
              />
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              className="w-full bg-gradient-to-l from-brand-cyan to-indigo-600 text-[#0d2530] font-black text-sm py-3 px-4 rounded-xl shadow-lg shadow-brand-cyan/10 hover:brightness-110 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer mt-2"
            >
              <Shield className="w-4 h-4 shrink-0" />
              تسجيل الدخول للمنظومة
            </button>
          </form>
        </div>

        {/* Demo credentials hidden as per user request */}
      </main>

      {/* Footer corporate logo and labels */}
      <footer className="w-full text-center text-[10px] text-text-dim mt-4 z-10 leading-loose">
        <p>© ٢٠٢٦ الشركة القابضة لمياه الشرب والصرف الصحي - قطاع تكنولوجيا المعلومات</p>
        <p>التطوير التقني والتشغيلي الموحد للمحطات والشبكات الرقمية</p>
        <p className="font-bold text-brand-cyan mt-1">برمجة وتطوير مهندس هاني البسيوني</p>
      </footer>
    </div>
  );
}
