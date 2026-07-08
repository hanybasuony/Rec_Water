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
  const [role, setRole] = useState<'admin' | 'operator'>('operator');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [adminUsername, setAdminUsername] = useState<string>('admin');
  const [password, setPassword] = useState<string>('');
  const [showStationDropdown, setShowStationDropdown] = useState<boolean>(false);

  // Filter users based on selected role
  const filteredUsers = users.filter(u => u.role === role);

  // Set default selected user when users list or role changes
  useEffect(() => {
    if (role === 'operator' && filteredUsers.length > 0) {
      // Find default or first operator
      setSelectedUserId(filteredUsers[0].id);
    } else {
      setSelectedUserId('');
    }
    setPassword('');
  }, [role, selectedStationId, users.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (role === 'operator') {
      const selectedUser = users.find(u => u.id === selectedUserId);
      if (!selectedUser) {
        setErrorMessage('الرجاء اختيار اسم المناوب.');
        return;
      }
      if (selectedUser.password === password) {
        onLogin(selectedUser);
      } else {
        setErrorMessage('كلمة المرور غير صحيحة. يرجى المحاولة مرة أخرى.');
      }
    } else {
      // Admin login
      const cleanUsername = adminUsername.trim().toLowerCase();
      const adminUser = users.find(u => 
        u.role === 'admin' && 
        u.username.toLowerCase() === cleanUsername
      );

      if (adminUser) {
        if (adminUser.password === password) {
          onLogin(adminUser);
        } else {
          setErrorMessage('كلمة مرور المدير غير صحيحة.');
        }
      } else {
        setErrorMessage('اسم مستخدم المدير غير موجود.');
      }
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

            {/* 2. Role Selector Tab */}
            <div className="p-1 bg-[#161c22] border border-border-custom/50 rounded-xl grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setRole('operator')}
                className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  role === 'operator'
                    ? 'bg-panel border border-border-custom text-brand-cyan shadow-sm font-black'
                    : 'text-text-dim hover:text-text-main'
                }`}
              >
                <span>⚙️ مسؤول وردية</span>
              </button>
              <button
                type="button"
                onClick={() => setRole('admin')}
                className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  role === 'admin'
                    ? 'bg-panel border border-border-custom text-brand-amber shadow-sm font-black'
                    : 'text-text-dim hover:text-text-main'
                }`}
              >
                <span>🔑 مدير المحطة</span>
              </button>
            </div>

            {/* 3. Credentials Input */}
            {role === 'operator' ? (
              /* Dropdown of operators list for that station */
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-dim flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-brand-cyan" /> اختر اسم المناوب / مسؤول الوردية
                </label>
                {filteredUsers.length > 0 ? (
                  <select
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    className="w-full bg-panel-alt border border-border-custom text-text-main px-4 py-3 rounded-xl text-sm outline-none focus:border-brand-cyan/60 font-bold cursor-pointer"
                  >
                    {filteredUsers.map(user => (
                      <option key={user.id} value={user.id}>
                        {user.name} ({user.username})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="bg-panel-alt border border-border-custom/40 text-text-dim px-3 py-2.5 rounded-xl text-xs text-center italic">
                    جاري تعيين حسابات المناوبين الافتراضية...
                  </div>
                )}
              </div>
            ) : (
              /* Admin input text field */
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-text-dim flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-brand-amber" /> اسم مستخدم مدير النظام
                </label>
                <input
                  type="text"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="مثال: admin"
                  required
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-4 py-3 rounded-xl text-sm outline-none focus:border-brand-cyan/60 font-mono text-left font-bold"
                  dir="ltr"
                />
              </div>
            )}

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

        {/* Demo Credentials Alert Helper */}
        <div className="mt-4 bg-[#1e2315]/40 border border-[#4d6a1b]/40 rounded-xl p-3 text-xs leading-loose text-center text-brand-green">
          <p className="font-extrabold">⚠️ حسابات الدخول الافتراضية للتجربة:</p>
          <div className="grid grid-cols-2 gap-2 mt-1.5 text-[10px] font-sans">
            <div className="bg-[#1e2315]/80 p-1.5 rounded">
              <span className="font-bold">المناوب:</span> اختر من القائمة <br /> 
              <span className="font-bold">الباسورد:</span> <code className="bg-black/30 px-1 py-0.5 rounded">1234</code>
            </div>
            <div className="bg-[#1e2315]/80 p-1.5 rounded">
              <span className="font-bold">المدير:</span> <code className="bg-black/30 px-1 py-0.5 rounded">admin</code> <br /> 
              <span className="font-bold">الباسورد:</span> <code className="bg-black/30 px-1 py-0.5 rounded">admin</code>
            </div>
          </div>
        </div>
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
