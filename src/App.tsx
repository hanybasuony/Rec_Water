/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, Fragment } from 'react';
import { exportElementToPdf } from './lib/pdfExport';
import { 
  Play, 
  Square, 
  Plus, 
  Download, 
  Trash2, 
  Clock, 
  User, 
  Search, 
  Filter, 
  Activity, 
  Calendar, 
  Layers, 
  Printer, 
  FileDown, 
  Eye,
  Droplet,
  ChevronDown,
  Check,
  LogOut,
  MapPin,
  Shield,
  Sliders,
  Database,
  Building2,
  Power,
  AlertTriangle,
  FlaskConical,
  Flame,
  Edit3,
  RefreshCw,
  Waves,
  Menu,
  X,
  ShieldCheck,
  PanelRightClose,
  PanelRightOpen,
  Cloud
} from 'lucide-react';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  orderBy, 
  limit,
  getDocs,
  collectionGroup
} from 'firebase/firestore';
import { db } from './firebase';
import { Pump, PumpEvent, HourlyLog, DailySheet, DailySheetRow, Station, AppUser, TabPermissionKey } from './types';
import { EditableCell } from './components/EditableCell';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { DailyReportTab } from './components/DailyReportTab';
import { WashPumpsTab } from './components/WashPumpsTab';
import { ShiftsTab } from './components/ShiftsTab';
import { BoosterChlorinePumpsTab } from './components/BoosterChlorinePumpsTab';
import { AlumHouseTab } from './components/AlumHouseTab';
import { FilteredPumpsTab } from './components/FilteredPumpsTab';
import { TreatmentUnitsTab } from './components/TreatmentUnitsTab';
import { UsersTab } from './components/UsersTab';
import { PermissionsTab } from './components/PermissionsTab';
import { LogsTab } from './components/LogsTab';
import { AdminReportTab } from './components/AdminReportTab';
import { BackupRestoreTab } from './components/BackupRestoreTab';
import { LoginScreen } from './components/LoginScreen';
import { processBackwashAutomationForStation } from './lib/backwashAutomation';
import { processDailyPumpRotation, rotatePumpsForType } from './lib/pumpRotation';
import { isMahallaAbuAliStation, isExcludedFromPumpRotation } from './lib/stationUtils';
import { resolveUserPermissions } from './lib/permissions';
import { hashPasswordSha256 } from './lib/crypto';
import { BrandMark, COMPANY_LOGO_URL } from './components/BrandMark';
import { PrintReportLayout, PrintReportSignatures, triggerInstitutionalPrint } from './components/PrintReportChrome';

const logoUrl = COMPANY_LOGO_URL;

const DEFAULT_HOURS = [
  "8:00 ص", "9:00 ص", "10:00 ص", "11:00 ص", "12:00 م", "1:00 م", "2:00 م", "3:00 م",
  "4:00 م", "5:00 م", "6:00 م", "7:00 م", "8:00 م", "9:00 م", "10:00 م", "11:00 م",
  "12:00 ص", "1:00 ص", "2:00 ص", "3:00 ص", "4:00 ص", "5:00 ص", "6:00 ص", "7:00 ص"
];

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function getTodayStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

const formatDateTime = (timestamp: number) => {
  const d = new Date(timestamp);
  return d.toLocaleString('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
};


export default function App() {
  const [stationsLoaded, setStationsLoaded] = useState<boolean>(false);

  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => {
    const saved = localStorage.getItem('currentUser');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        return null;
      }
    }
    return null;
  });
  const [users, setUsers] = useState<AppUser[]>([]);

  const [pumps, setPumps] = useState<Pump[]>([]);
  const [events, setEvents] = useState<PumpEvent[]>([]);
  const [operator, setOperator] = useState<string>('');
  const [stationName, setStationName] = useState<string>('');
  const [stationNameDraft, setStationNameDraft] = useState<string>('');
  const [operatorDraft, setOperatorDraft] = useState<string>('');
  const [hourly, setHourly] = useState<HourlyLog>({});
  const [dailySheet, setDailySheet] = useState<DailySheet | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr());
  
  // UI states
  const [activeTab, setActiveTab] = useState<'report' | 'shifts' | 'control' | 'filtered' | 'wash' | 'booster' | 'alum' | 'treatment' | 'users' | 'permissions' | 'logs' | 'admin_report' | 'backup'>('report');
  const [selectedPermissionUserId, setSelectedPermissionUserId] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('sidebarCollapsed') === 'true';
  });
  const [sidebarSearch, setSidebarSearch] = useState<string>('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [hoveredNavTooltip, setHoveredNavTooltip] = useState<{ label: string; count?: string; top: number } | null>(null);
  const [filterPumpId, setFilterPumpId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [stopPumpModal, setStopPumpModal] = useState<Pump | null>(null);
  const [stopNote, setStopNote] = useState<string>('');
  const [deletePumpModal, setDeletePumpModal] = useState<{ id: string; name: string } | null>(null);
  const [deleteEventModal, setDeleteEventModal] = useState<string | null>(null);
  const [showPdfModal, setShowPdfModal] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Emergency station shutdown states
  const [showShutdownModal, setShowShutdownModal] = useState<boolean>(false);
  const [shutdownReason, setShutdownReason] = useState<string>('');
  const [shutdownLoading, setShutdownLoading] = useState<boolean>(false);
  const [shutdownLoadingText, setShutdownLoadingText] = useState<string>('');
  const [shutdownSuccessMessage, setShutdownSuccessMessage] = useState<string | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  });

  const isEmbedded = (() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch (e) {
      return true;
    }
  })();

  // Add Pump Modal states
  const [showAddPumpModal, setShowAddPumpModal] = useState<boolean>(false);
  const [newPumpName, setNewPumpName] = useState<string>('');
  const [newPumpDischarge, setNewPumpDischarge] = useState<string>('');
  const [newPumpPressure, setNewPumpPressure] = useState<string>('');
  const [newPumpAmperage, setNewPumpAmperage] = useState<string>('');
  const [newPumpCategory, setNewPumpCategory] = useState<'main' | 'nile_intake'>('main');
  
  const [tick, setTick] = useState<number>(0);

  // Stations State
  const [stations, setStations] = useState<Station[]>([]);
  const [selectedStationId, setSelectedStationId] = useState<string>(() => {
    return localStorage.getItem('selectedStationId') || 'main-station';
  });
  const [showAddStationModal, setShowAddStationModal] = useState<boolean>(false);
  const [newStationName, setNewStationName] = useState<string>('');
  const [showDeleteStationModal, setShowDeleteStationModal] = useState<Station | null>(null);
  const [showEditStationModal, setShowEditStationModal] = useState<Station | null>(null);
  const [editStationName, setEditStationName] = useState<string>('');
  const [editStationOperator, setEditStationOperator] = useState<string>('');
  const [isStationSelectorOpen, setIsStationSelectorOpen] = useState<boolean>(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);

  const activeStationExists = stations.some(s => s.id === selectedStationId);
  const mainStationExists = stations.some(s => s.id === 'main-station');

  // Sync draft inputs when stationName / operator update from Firestore
  useEffect(() => {
    setStationNameDraft(stationName);
  }, [stationName]);

  useEffect(() => {
    setOperatorDraft(operator);
  }, [operator]);

  // Close mobile drawer / dropdowns on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileSidebarOpen(false);
        setIsStationSelectorOpen(false);
        setHoveredNavTooltip(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setTick(t => t + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Real-time listener for Stations (direct Firestore connection)
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'stations'), (snapshot) => {
      const list: Station[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Station);
      });
      setStations(list);
      setStationsLoaded(true);

      if (snapshot.empty) {
        const defaultId = 'main-station';
        setDoc(doc(db, 'stations', defaultId), {
          id: defaultId,
          name: 'المحطة الرئيسية',
          operator: 'مشغل افتراضي',
          createdAt: Date.now()
        }).catch((err) => console.error('Failed seeding main-station:', err));
        localStorage.setItem('selectedStationId', defaultId);
        setSelectedStationId(defaultId);
      } else {
        const fallbackId = list.find(s => s.id === 'main-station')?.id || list[0].id;
        setSelectedStationId(prev => {
          if (list.some(s => s.id === prev)) return prev;
          localStorage.setItem('selectedStationId', fallbackId);
          return fallbackId;
        });
      }
    }, (error) => {
      console.error("Stations listener error:", error);
      setStationsLoaded(true);
      setErrorMessage(`خطأ في جلب قائمة المحطات: ${error.message}`);
    });
    return () => unsubscribe();
  }, []);

  // Continuous background timer for Filter Backwash Automation & 24h Daily Pump Rotation
  useEffect(() => {
    if (!currentUser || !selectedStationId || !activeStationExists) return;
    const interval = setInterval(() => {
      processBackwashAutomationForStation(selectedStationId);
      processDailyPumpRotation(selectedStationId);
    }, 2000);
    return () => clearInterval(interval);
  }, [currentUser?.id, selectedStationId, activeStationExists]);

  // Real-time listener for Pumps
  useEffect(() => {
    if (!selectedStationId || !activeStationExists) {
      return;
    }

    const unsubscribe = onSnapshot(collection(db, 'stations', selectedStationId, 'pumps'), (snapshot) => {
      const list: Pump[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Pump);
      });
      list.sort((a, b) => {
        const orderA = (a as any).order ?? 0;
        const orderB = (b as any).order ?? 0;
        return orderA - orderB;
      });
      setPumps(list);

      if (snapshot.empty) {
        const p1Id = uid();
        const p2Id = uid();
        setDoc(doc(db, 'stations', selectedStationId, 'pumps', p1Id), {
          id: p1Id,
          name: 'طلمبة عكرة 1',
          status: 'stopped',
          currentStart: null,
          totalSeconds: 0,
          order: Date.now()
        }).catch(() => {});
        setDoc(doc(db, 'stations', selectedStationId, 'pumps', p2Id), {
          id: p2Id,
          name: 'طلمبة عكرة 2',
          status: 'stopped',
          currentStart: null,
          totalSeconds: 0,
          order: Date.now() + 1000
        }).catch(() => {});
      }
    }, (error) => {
      setErrorMessage(`خطأ في جلب بيانات الطلمبات العكرة: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, activeStationExists]);

  // Real-time listener for Events
  useEffect(() => {
    if (!selectedStationId || !activeStationExists) {
      return;
    }

    const q = query(collection(db, 'stations', selectedStationId, 'events'), orderBy('timestamp', 'desc'), limit(200));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: PumpEvent[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as PumpEvent);
      });
      setEvents(list);
    }, (error) => {
      setErrorMessage(`خطأ في جلب سجل الأحداث: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, activeStationExists]);

  // Real-time listener for Station settings
  useEffect(() => {
    if (!selectedStationId || !activeStationExists) {
      return;
    }

    const unsubscribe = onSnapshot(doc(db, 'stations', selectedStationId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setStationName(data.name || '');
        if (!localStorage.getItem('currentUser')) {
          setOperator(data.operator || '');
        }
      }
    }, (error) => {
      setErrorMessage(`خطأ في جلب إعدادات المحطة: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId, activeStationExists]);

  // Real-time listener for Users (direct Firestore authentication & management)
  useEffect(() => {
    if (!stationsLoaded || !selectedStationId || !activeStationExists) {
      return;
    }

    let unsubscribe: () => void = () => {};

    const userPerms = resolveUserPermissions(currentUser);
    const canManageAllUsers = Boolean(
      currentUser && (currentUser.role === 'admin' || userPerms.tabs.users || userPerms.tabs.permissions)
    );

    if (canManageAllUsers) {
      // Admin or user with users/permissions management sees ALL users from all stations across the system
      unsubscribe = onSnapshot(collectionGroup(db, 'users'), (snapshot) => {
        const list: AppUser[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          const parentStationId = d.ref.parent.parent?.id || '';
          list.push({ 
            id: d.id, 
            path: d.ref.path,
            ...data,
            stationId: data.stationId || parentStationId
          } as AppUser);
        });
        // Sort in memory by createdAt
        list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

        // In-memory corrections and filtering
        let processedList = list.map(u => {
          if (u.id === 'default-admin') {
            return {
              ...u,
              name: 'مدير عام المنطقة',
              stationName: 'مدير عام المنطقة',
              role: 'admin' as const
            };
          }
          return u;
        });

        processedList = processedList.filter(u => {
          if (u.id === 'default-admin') return true;
          if (u.role === 'admin') return false; // Only one admin is allowed
          if (u.name === 'مدير عام المحطة' || u.name === 'مدير عام المحطه' || u.name?.includes('مدير عام المحطة') || u.name?.includes('مدير عام المحطه')) {
            return false;
          }
          return true;
        });

        // Deduplicate list by id (keeping the first/main one)
        const uniqueList: AppUser[] = [];
        const seenIds = new Set<string>();
        for (const u of processedList) {
          if (!seenIds.has(u.id)) {
            seenIds.add(u.id);
            uniqueList.push(u);
          }
        }

        setUsers(uniqueList);

        // Live sync currentUser's permissions & profile when updated in Firestore
        if (currentUser) {
          const matchedSelf = uniqueList.find(u => u.id === currentUser.id);
          if (matchedSelf) {
            const nextPermsStr = JSON.stringify(matchedSelf.permissions || null);
            const currPermsStr = JSON.stringify(currentUser.permissions || null);
            if (nextPermsStr !== currPermsStr || matchedSelf.name !== currentUser.name) {
              setCurrentUser(prev =>
                prev
                  ? {
                      ...prev,
                      permissions: matchedSelf.permissions,
                      name: matchedSelf.name,
                      stationId: matchedSelf.stationId || prev.stationId,
                      stationName: matchedSelf.stationName || prev.stationName,
                    }
                  : null
              );
            }
          }
        }

        // Auto-correct default admin properties to 'مدير عام المنطقة' in Firestore
        const defaultAdmin = list.find(u => u.id === 'default-admin' && (u.stationId === 'main-station' || !u.stationId));
        if (defaultAdmin && (defaultAdmin.name !== 'مدير عام المنطقة' || defaultAdmin.stationName !== 'مدير عام المنطقة')) {
          setDoc(doc(db, 'stations', 'main-station', 'users', 'default-admin'), {
            name: 'مدير عام المنطقة',
            stationName: 'مدير عام المنطقة'
          }, { merge: true });
        }

        // Delete default-admin if it resides in any station other than 'main-station'
        const redundantDefaultAdmins = list.filter(u => u.id === 'default-admin' && u.stationId && u.stationId !== 'main-station');
        redundantDefaultAdmins.forEach(async (u) => {
          try {
            if (u.path) {
              await deleteDoc(doc(db, u.path));
            } else {
              await deleteDoc(doc(db, 'stations', u.stationId || 'main-station', 'users', 'default-admin'));
            }
          } catch (e) {
            console.error("Error deleting redundant default-admin:", e);
          }
        });

        // Delete any other admins or users with the name 'مدير عام المحطة' across the entire system from Firestore
        const otherAdmins = list.filter(u => 
          (u.role === 'admin' && u.id !== 'default-admin') || 
          u.name === 'مدير عام المحطة' || 
          u.name === 'مدير عام المحطه' || 
          u.name?.includes('مدير عام المحطة') || 
          u.name?.includes('مدير عام المحطه')
        );
        if (otherAdmins.length > 0) {
          otherAdmins.forEach(async (otherAdmin) => {
            if (otherAdmin.id !== 'default-admin') {
              if (otherAdmin.path) {
                await deleteDoc(doc(db, otherAdmin.path));
              } else {
                await deleteDoc(doc(db, 'stations', otherAdmin.stationId || 'main-station', 'users', otherAdmin.id));
              }
            }
          });
        }
      }, (error) => {
        console.error("Collection group users listener error:", error);
        setErrorMessage(`خطأ في جلب حسابات المستخدمين العامة: ${error.message}`);
      });
    } else {
      // Normal flow or Login Screen: fetch users for the selected station
      // Also fetch default-admin to allow admin login at any station
      const defaultAdminRef = doc(db, 'stations', 'main-station', 'users', 'default-admin');
      let adminSnapData: any = null;
      let stationSnapshot: any = null;

      const handleUpdate = (adminData: any, snapshot: any) => {
        if (!snapshot) return;
        const list: AppUser[] = [];
        snapshot.forEach((d: any) => {
          const data = d.data();
          const parentStationId = d.ref.parent.parent?.id || '';
          list.push({ 
            id: d.id, 
            path: d.ref.path,
            ...data,
            stationId: data.stationId || parentStationId
          } as AppUser);
        });

        // Add default-admin if not present in the list
        if (adminData && !list.some(u => u.id === 'default-admin')) {
          list.push({
            id: 'default-admin',
            path: defaultAdminRef.path,
            stationId: 'main-station',
            ...adminData
          } as AppUser);
        }

        // Sort in memory by createdAt
        list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

        // In-memory corrections and filtering
        let processedList = list.map(u => {
          if (u.id === 'default-admin') {
            return {
              ...u,
              name: 'مدير عام المنطقة',
              stationName: 'مدير عام المنطقة',
              role: 'admin' as const
            };
          }
          return u;
        });

        processedList = processedList.filter(u => {
          if (u.id === 'default-admin') return true;
          if (u.role === 'admin') return false; // Only one admin is allowed
          if (u.name === 'مدير عام المحطة' || u.name === 'مدير عام المحطه' || u.name?.includes('مدير عام المحطة') || u.name?.includes('مدير عام المحطه')) {
            return false;
          }
          return true;
        });

        // Deduplicate list by id (keeping the first/main one)
        const uniqueList: AppUser[] = [];
        const seenIds = new Set<string>();
        for (const u of processedList) {
          if (!seenIds.has(u.id)) {
            seenIds.add(u.id);
            uniqueList.push(u);
          }
        }

        setUsers(uniqueList);

        // Live sync currentUser's permissions when updated in Firestore
        if (currentUser) {
          const matchedSelf = uniqueList.find(u => u.id === currentUser.id);
          if (matchedSelf) {
            const nextPermsStr = JSON.stringify(matchedSelf.permissions || null);
            const currPermsStr = JSON.stringify(currentUser.permissions || null);
            if (nextPermsStr !== currPermsStr || matchedSelf.name !== currentUser.name) {
              setCurrentUser(prev =>
                prev
                  ? {
                      ...prev,
                      permissions: matchedSelf.permissions,
                      name: matchedSelf.name,
                      stationId: matchedSelf.stationId || prev.stationId,
                      stationName: matchedSelf.stationName || prev.stationName,
                    }
                  : null
              );
            }
          }
        }

        // Auto-correct default admin properties to 'مدير عام المنطقة' in Firestore
        const defaultAdmin = list.find(u => u.id === 'default-admin' && (u.stationId === 'main-station' || !u.stationId));
        if (defaultAdmin && (defaultAdmin.name !== 'مدير عام المنطقة' || defaultAdmin.stationName !== 'مدير عام المنطقة')) {
          setDoc(doc(db, 'stations', 'main-station', 'users', 'default-admin'), {
            name: 'مدير عام المنطقة',
            stationName: 'مدير عام المنطقة'
          }, { merge: true });
        }

        // Delete default-admin if it resides in any station other than 'main-station'
        const redundantDefaultAdmins = list.filter(u => u.id === 'default-admin' && u.stationId && u.stationId !== 'main-station');
        redundantDefaultAdmins.forEach(async (u) => {
          try {
            if (u.path) {
              await deleteDoc(doc(db, u.path));
            } else {
              await deleteDoc(doc(db, 'stations', u.stationId || 'main-station', 'users', 'default-admin'));
            }
          } catch (e) {
            console.error("Error deleting redundant default-admin:", e);
          }
        });

        // Delete any other admins or users with the name 'مدير عام المحطة' at this station if any exist in Firestore
        const otherAdmins = list.filter(u => 
          (u.role === 'admin' && u.id !== 'default-admin') || 
          u.name === 'مدير عام المحطة' || 
          u.name === 'مدير عام المحطه' || 
          u.name?.includes('مدير عام المحطة') || 
          u.name?.includes('مدير عام المحطه')
        );
        if (otherAdmins.length > 0) {
          otherAdmins.forEach(async (otherAdmin) => {
            if (otherAdmin.id !== 'default-admin') {
              if (otherAdmin.path) {
                await deleteDoc(doc(db, otherAdmin.path));
              } else {
                await deleteDoc(doc(db, 'stations', otherAdmin.stationId || 'main-station', 'users', otherAdmin.id));
              }
            }
          });
        }

        // If empty, auto-populate default user (only 1 user per station) with SHA-256 hashed password
        if (snapshot.empty) {
          const stationObj = stations.find(s => s.id === selectedStationId);
          const stName = stationObj?.name || 'المحطة الحالية';

          if (selectedStationId === 'main-station') {
            const adminId = 'default-admin';
            hashPasswordSha256('admin').then((passwordHash) => {
              setDoc(doc(db, 'stations', selectedStationId, 'users', adminId), {
                id: adminId,
                username: 'admin',
                name: 'مدير عام المنطقة',
                passwordHash,
                role: 'admin',
                createdAt: Date.now(),
                stationId: selectedStationId,
                stationName: 'مدير عام المنطقة'
              }).catch(() => {});
            });
          } else {
            const opId = `default-op-${selectedStationId}`;
            hashPasswordSha256('1234').then((passwordHash) => {
              setDoc(doc(db, 'stations', selectedStationId, 'users', opId), {
                id: opId,
                username: `operator_${selectedStationId.replace(/[^a-zA-Z0-9]/g, '')}`,
                name: `مشغل محطة ${stName}`,
                passwordHash,
                role: 'operator',
                createdAt: Date.now(),
                stationId: selectedStationId,
                stationName: stName
              }).catch(() => {});
            });
          }
        }
      };

      const unsubAdmin = mainStationExists
        ? onSnapshot(defaultAdminRef, (adminSnap) => {
            adminSnapData = adminSnap.exists() ? adminSnap.data() : null;
            handleUpdate(adminSnapData, stationSnapshot);
          }, (error) => {
            console.error("Default admin doc listener error:", error);
          })
        : () => {};

      const unsubUsers = onSnapshot(collection(db, 'stations', selectedStationId, 'users'), (snapshot) => {
        stationSnapshot = snapshot;
        handleUpdate(adminSnapData, stationSnapshot);
      }, (error) => {
        console.error("Users listener error:", error);
        setErrorMessage(`خطأ في جلب حسابات المستخدمين: ${error.message}`);
      });

      unsubscribe = () => {
        unsubAdmin();
        unsubUsers();
      };
    }

    return () => unsubscribe();
  }, [stationsLoaded, selectedStationId, activeStationExists, mainStationExists, currentUser, stations]);

  // Automatically sync active operator with logged-in user
  useEffect(() => {
    if (currentUser) {
      let correctedName = currentUser.name;
      if (currentUser.id === 'default-admin' || currentUser.role === 'admin') {
        correctedName = 'مدير عام المنطقة';
      }
      
      if (currentUser.name !== correctedName) {
        setCurrentUser(prev => prev ? { ...prev, name: correctedName } : null);
      }
      setOperator(correctedName);
    } else {
      setOperator('');
    }
  }, [currentUser]);

  // Log user activity helper
  const logUserActivity = async (action: string, target: string, details: string) => {
    if (!currentUser || !selectedStationId) return;
    try {
      const logId = `log-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      await setDoc(doc(db, 'stations', selectedStationId, 'activityLogs', logId), {
        id: logId,
        userId: currentUser.id,
        username: currentUser.username,
        name: currentUser.name,
        role: currentUser.role,
        stationId: selectedStationId,
        stationName: stationName || 'المحطة الرئيسية',
        action,
        target,
        details,
        timestamp: Date.now()
      });
    } catch (err) {
      console.error("Error writing activity log:", err);
    }
  };

  // Bind to window for global access from subcomponents
  useEffect(() => {
    (window as any).logUserActivity = logUserActivity;
    return () => {
      delete (window as any).logUserActivity;
    };
  }, [currentUser, selectedStationId, stationName]);

  const handleLogin = async (user: AppUser) => {
    setCurrentUser(user);
    // Log login
    try {
      const logId = `log-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const targetStationId = user.stationId || selectedStationId;
      await setDoc(doc(db, 'stations', targetStationId, 'activityLogs', logId), {
        id: logId,
        userId: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
        stationId: targetStationId,
        stationName: user.stationName || stationName || 'المحطة الرئيسية',
        action: 'login',
        target: 'تسجيل الدخول',
        details: `قام المستخدم ${user.name} بتسجيل الدخول إلى النظام`,
        timestamp: Date.now()
      });
    } catch (err) {
      console.error("Error logging login:", err);
    }
  };

  const handleLogout = async () => {
    if (currentUser) {
      try {
        const logId = `log-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        await setDoc(doc(db, 'stations', selectedStationId, 'activityLogs', logId), {
          id: logId,
          userId: currentUser.id,
          username: currentUser.username,
          name: currentUser.name,
          role: currentUser.role,
          stationId: selectedStationId,
          stationName: stationName || 'المحطة الرئيسية',
          action: 'logout',
          target: 'تسجيل الخروج',
          details: `قام المستخدم ${currentUser.name} بتسجيل الخروج من النظام`,
          timestamp: Date.now()
        });
      } catch (err) {
        console.error("Error logging logout:", err);
      }
    }
    setCurrentUser(null);
    localStorage.removeItem('currentUser');
  };

  // Sync currentUser state to localStorage
  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('currentUser', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('currentUser');
    }
  }, [currentUser]);

  const userPermissions = resolveUserPermissions(currentUser);

  // Persist sidebar collapsed state
  useEffect(() => {
    localStorage.setItem('sidebarCollapsed', String(isSidebarCollapsed));
  }, [isSidebarCollapsed]);

  // Security enforcement: Force users without switchStations permission to stay on their assigned station
  useEffect(() => {
    if (currentUser && !userPermissions.actions.switchStations) {
      const userStationId = currentUser.stationId;
      if (userStationId && selectedStationId !== userStationId) {
        setSelectedStationId(userStationId);
        localStorage.setItem('selectedStationId', userStationId);
      }
    }
  }, [currentUser, selectedStationId, userPermissions.actions.switchStations]);

  // Tab access enforcement: switch to first allowed tab if current activeTab is disabled
  useEffect(() => {
    if (!currentUser) return;
    if (!userPermissions.tabs[activeTab]) {
      const fallbackOrder: Array<typeof activeTab> = [
        'report',
        'control',
        'filtered',
        'wash',
        'booster',
        'alum',
        'treatment',
        'shifts',
        'logs',
        'admin_report',
        'users',
        'permissions',
        'backup',
      ];
      const allowed = fallbackOrder.find(t => userPermissions.tabs[t]);
      if (allowed) {
        setActiveTab(allowed);
      }
    }
  }, [currentUser, activeTab, userPermissions]);

  // Real-time listener for the 24-hour Daily Sheet log
  useEffect(() => {
    if (!selectedStationId || !activeStationExists) {
      return;
    }

    const docRef = doc(db, 'stations', selectedStationId, 'daily_sheets', selectedDate);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setDailySheet(docSnap.data() as DailySheet);
      } else {
        const defaultRows: DailySheetRow[] = DEFAULT_HOURS.map(hour => ({
          hourLabel: hour,
          totalFlow: '',
          voltage: (Math.floor(Math.random() * (410 - 365 + 1)) + 365).toString(),
          ampPhase1: '',
          ampPhase2: '',
          ampPhase3: '',
          pump1Flow: '',
          pump1Amps: '',
          pump2Flow: '',
          pump2Amps: '',
          pump3Flow: '',
          pump3Amps: '',
          notes: ''
        }));
        setDailySheet({
          dateStr: selectedDate,
          rows: defaultRows
        });
      }
    }, (error) => {
      setErrorMessage(`خطأ في جلب مخطط التشغيل اليومي: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedDate, selectedStationId, activeStationExists]);

  // Operational Handlers
  const getPumpLiveSeconds = (pump: Pump) => {
    let total = pump.totalSeconds;
    if (pump.status === 'running' && pump.currentStart) {
      total += (Date.now() - pump.currentStart) / 1000;
    }
    return total;
  };

  const handleTogglePump = async (pumpId: string) => {
    if (!userPermissions.actions.togglePumps) {
      setErrorMessage('عذراً، غير مصرح لك بتشغيل أو إيقاف الطلمبات.');
      return;
    }
    const pump = pumps.find(p => p.id === pumpId);
    if (!pump) return;

    try {
      setErrorMessage('');
      if (pump.status === 'stopped') {
        await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pumpId), {
          status: 'running',
          currentStart: Date.now()
        });

        const eventId = uid();
        await setDoc(doc(db, 'stations', selectedStationId, 'events', eventId), {
          id: eventId,
          pumpId: pump.id,
          pumpName: pump.name,
          type: 'start',
          timestamp: Date.now(),
          operator,
          note: ''
        });
        
        logUserActivity('update', 'تشغيل الطلمبات العكرة', `بدء تشغيل الطلمبة العكرة: ${pump.name}`);
      } else {
        setStopPumpModal(pump);
        setStopNote('');
      }
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء تغيير حالة الطلمبة العكرة: ${e.message || e}`);
    }
  };

  const confirmStopPump = async () => {
    if (!stopPumpModal) return;

    try {
      setErrorMessage('');
      const elapsed = stopPumpModal.currentStart ? (Date.now() - stopPumpModal.currentStart) / 1000 : 0;
      
      await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', stopPumpModal.id), {
        status: 'stopped',
        totalSeconds: stopPumpModal.totalSeconds + elapsed,
        currentStart: null
      });

      const eventId = uid();
      await setDoc(doc(db, 'stations', selectedStationId, 'events', eventId), {
        id: eventId,
        pumpId: stopPumpModal.id,
        pumpName: stopPumpModal.name,
        type: 'stop',
        timestamp: Date.now(),
        operator,
        note: stopNote.trim()
      });

      logUserActivity('update', 'تشغيل الطلمبات العكرة', `إيقاف تشغيل الطلمبة العكرة: ${stopPumpModal.name}${stopNote.trim() ? ` بملحوظة: ${stopNote.trim()}` : ''}`);

      setStopPumpModal(null);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء إيقاف الطلمبة العكرة: ${e.message || e}`);
    }
  };

  const handleAddPump = (category: 'main' | 'nile_intake' = 'main') => {
    if (!userPermissions.actions.addDeleteEquipment) {
      setErrorMessage('عذراً، غير مصرح لك بإضافة طلمبات جديدة.');
      return;
    }
    setNewPumpCategory(category);
    if (category === 'nile_intake') {
      const nileCount = pumps.filter(p => p.category === 'nile_intake' || p.isNileIntake || p.name.includes('مأخذ النيل') || p.name.includes('نيل')).length + 1;
      setNewPumpName(`طلمبة عكرة مأخذ النيل ${nileCount}`);
    } else {
      const mainCount = pumps.filter(p => p.category !== 'nile_intake' && !p.isNileIntake && !p.name.includes('مأخذ النيل')).length + 1;
      setNewPumpName(`طلمبة عكرة ${mainCount}`);
    }
    setNewPumpDischarge('');
    setNewPumpPressure('');
    setNewPumpAmperage('');
    setShowAddPumpModal(true);
  };

  const confirmAddPump = async () => {
    if (!newPumpName.trim()) {
      setErrorMessage('الرجاء إدخال اسم الطلمبة العكرة');
      return;
    }

    try {
      setErrorMessage('');
      const pumpId = uid();
      const dischargeNum = newPumpDischarge.trim() !== '' ? parseFloat(newPumpDischarge) : null;
      const pressureNum = newPumpPressure.trim() !== '' ? parseFloat(newPumpPressure) : null;
      const amperageNum = newPumpAmperage.trim() !== '' ? parseFloat(newPumpAmperage) : null;
      const isNile = newPumpCategory === 'nile_intake' || newPumpName.includes('مأخذ النيل') || newPumpName.includes('نيل');

      await setDoc(doc(db, 'stations', selectedStationId, 'pumps', pumpId), {
        id: pumpId,
        name: newPumpName.trim(),
        status: 'stopped',
        currentStart: null,
        totalSeconds: 0,
        order: Date.now(),
        discharge: dischargeNum,
        pressure: pressureNum,
        amperage: amperageNum,
        category: newPumpCategory,
        isNileIntake: isNile
      });

      const eventId = uid();
      const noteStr = `تم إضافة طلمبة عكرة جديدة (${isNile ? 'قسم مأخذ النيل' : 'القسم الرئيسي'}): ${newPumpName.trim()}`;

      await setDoc(doc(db, 'stations', selectedStationId, 'events', eventId), {
        id: eventId,
        pumpId: pumpId,
        pumpName: newPumpName.trim(),
        type: 'add',
        timestamp: Date.now(),
        operator,
        note: noteStr
      });

      logUserActivity('create', 'تشغيل الطلمبات العكرة', `إضافة طلمبة عكرة جديدة باسم: ${newPumpName.trim()} (${isNile ? 'مأخذ النيل' : 'رئيسية'})`);

      setShowAddPumpModal(false);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء إضافة الطلمبة العكرة: ${e.message || e}`);
    }
  };

  const handleDeletePump = (pumpId: string, name: string) => {
    if (!userPermissions.actions.addDeleteEquipment) {
      setErrorMessage('عذراً، غير مصرح لك بحذف الطلمبات.');
      return;
    }
    setDeletePumpModal({ id: pumpId, name });
  };

  const confirmDeletePump = async () => {
    if (!deletePumpModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'pumps', deletePumpModal.id));
      logUserActivity('delete', 'تشغيل الطلمبات العكرة', `حذف الطلمبة العكرة: ${deletePumpModal.name}`);
      setDeletePumpModal(null);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حذف الطلمبة العكرة: ${e.message || e}`);
    }
  };

  const handleDeleteEvent = (eventId: string) => {
    if (!userPermissions.actions.deleteLogs) {
      setErrorMessage('عذراً، غير مصرح لك بحذف سجلات الأحداث.');
      return;
    }
    setDeleteEventModal(eventId);
  };

  const confirmDeleteEvent = async () => {
    if (!deleteEventModal) return;
    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', selectedStationId, 'events', deleteEventModal));
      logUserActivity('delete', 'سجل الأحداث', `حذف حدث من سجل أحداث المياه العكرة`);
      setDeleteEventModal(null);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حذف الحدث: ${e.message || e}`);
    }
  };


  const handleRenamePump = async (pumpId: string, newName: string) => {
    if (!newName.trim()) return;
    try {
      setErrorMessage('');
      await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pumpId), { name: newName });
      logUserActivity('edit', 'تغيير اسم الطلمبة العكرة', `تعديل اسم الطلمبة العكرة إلى: ${newName}`);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء إعادة تسمية الطلمبة العكرة: ${e.message || e}`);
    }
  };

  const shutdownReasonLabels: { [key: string]: string } = {
    power_outage: 'انقطاع التيار الكهربائي',
    canal_cleaning: 'التطهير في الترعة (المجرى المائي)',
    network_maintenance: 'صيانة بالشبكات الخارجية',
    internal_maintenance: 'صيانة داخلية بالمحطة'
  };

  const handleShutdownEntireStation = async (reasonCode: string) => {
    const reasonLabel = shutdownReasonLabels[reasonCode] || reasonCode;
    const now = Date.now();
    let affectedCount = 0;

    try {
      setErrorMessage('');
      setShutdownLoading(true);
      setShutdownLoadingText('جاري إيقاف جميع الطلمبات والمعدات بالمحطة...');

      const collectionsToStop = [
        { path: 'pumps', eventPath: 'events', label: 'طلمبة عكرة' },
        { path: 'filteredPumps', eventPath: 'filteredEvents', label: 'طلمبة مرشحة' },
        { path: 'washPumps', eventPath: 'washEvents', label: 'طلمبة غسيل/بلاور' },
        { path: 'boosterPumps', eventPath: 'boosterEvents', label: 'طلمبة بوستر' },
        { path: 'boosterInjectors', eventPath: 'boosterEvents', label: 'جهاز حقن كلور', isInjector: true }
      ];

      for (const col of collectionsToStop) {
        const colRef = collection(db, 'stations', selectedStationId, col.path);
        const snap = await getDocs(colRef);
        
        for (const d of snap.docs) {
          const data = d.data();
          if (data.status === 'running') {
            const elapsed = data.currentStart ? (now - data.currentStart) / 1000 : 0;
            const updatedTotalSeconds = (data.totalSeconds || 0) + elapsed;
            
            // Stop the equipment
            await updateDoc(doc(db, 'stations', selectedStationId, col.path, d.id), {
              status: 'stopped',
              totalSeconds: updatedTotalSeconds,
              currentStart: null
            });

            // Write stop event
            const eventId = uid();
            await setDoc(doc(db, 'stations', selectedStationId, col.eventPath, eventId), {
              id: eventId,
              pumpId: d.id,
              pumpName: data.name || col.label,
              type: 'stop',
              timestamp: now,
              operator: operator || currentUser?.name || 'مشرف النظام',
              note: `توقف كامل للمحطة بسبب: ${reasonLabel}`,
              ...(col.isInjector ? { isInjector: true } : {})
            });

            affectedCount++;
          }
        }
      }

      // Log general activity
      logUserActivity('update', 'إيقاف طوارئ كامل للمحطة', `إيقاف تشغيل المحطة بالكامل لسبب: ${reasonLabel}. تم إيقاف عدد (${affectedCount}) من المعدات النشطة.`);

      setShutdownSuccessMessage(`تم إيقاف المحطة بالكامل بنجاح! تم إيقاف جميع المعدات والملحقات النشطة (عدد: ${affectedCount}) وتسجيل الأحداث بسجل التشغيل بنجاح.`);
      setShowShutdownModal(false);
    } catch (err: any) {
      console.error('Error during station shutdown:', err);
      setErrorMessage(`حدث خطأ أثناء إيقاف المحطة بالكامل: ${err.message || err}`);
    } finally {
      setShutdownLoading(false);
    }
  };

  // Helper calculation functions passed to dashboard/reports
  const getHourTimeRange = (hourLabel: string, dateStr: string) => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const match = hourLabel.match(/(\d+):00\s+(ص|م)/);
    if (!match) return null;
    let hr = parseInt(match[1], 10);
    const period = match[2];
    if (period === 'م' && hr !== 12) {
      hr += 12;
    } else if (period === 'ص' && hr === 12) {
      hr = 0;
    }
    const targetDate = new Date(year, month - 1, day, hr, 0, 0, 0);
    if (hr < 8) {
      targetDate.setDate(targetDate.getDate() + 1);
    }
    const startMs = targetDate.getTime();
    const endMs = startMs + 60 * 60 * 1000;
    return { startMs, endMs };
  };

  const getPumpRunningIntervals = (pumpId: string) => {
    const pumpEvents = [...events]
      .filter(e => e.pumpId === pumpId && (e.type === 'start' || e.type === 'stop'))
      .sort((a, b) => a.timestamp - b.timestamp);
    const intervals: { start: number; end: number }[] = [];
    let activeStart: number | null = null;
    pumpEvents.forEach(e => {
      if (e.type === 'start') {
        activeStart = e.timestamp;
      } else if (e.type === 'stop') {
        if (activeStart !== null) {
          intervals.push({ start: activeStart, end: e.timestamp });
          activeStart = null;
        } else {
          const range8Am = getHourTimeRange("8:00 ص", selectedDate);
          const startOfShift = range8Am ? range8Am.startMs : 0;
          intervals.push({ start: startOfShift, end: e.timestamp });
        }
      }
    });
    if (activeStart !== null) {
      intervals.push({ start: activeStart, end: Date.now() });
    }
    return intervals;
  };

  const getPumpActiveMinutesInInterval = (pumpId: string, hourLabel: string) => {
    const range = getHourTimeRange(hourLabel, selectedDate);
    if (!range) return 0;
    const { startMs, endMs } = range;
    const intervals = getPumpRunningIntervals(pumpId);
    let totalOverlapMs = 0;
    intervals.forEach(interval => {
      const overlapStart = Math.max(interval.start, startMs);
      const overlapEnd = Math.min(interval.end, endMs);
      if (overlapStart < overlapEnd) {
        totalOverlapMs += (overlapEnd - overlapStart);
      }
    });
    return Math.round(totalOverlapMs / (60 * 1000));
  };

  const getPumpDisplayValues = (row: DailySheetRow, pump: Pump) => {
    const pData = row.pumpsData?.[pump.id] || { flow: '', amps: '' };
    const activeMins = getPumpActiveMinutesInInterval(pump.id, row.hourLabel);
    const wasRunning = activeMins > 0;
    let displayFlow = pData.flow;
    let displayAmps = pData.amps;
    if (wasRunning) {
      if (displayFlow === '') {
        displayFlow = pump.discharge !== null && pump.discharge !== undefined ? pump.discharge.toString() : '';
      }
      if (displayAmps === '') {
        displayAmps = pump.amperage !== null && pump.amperage !== undefined ? pump.amperage.toString() : '';
      }
    } else {
      if (displayFlow === '') displayFlow = '0';
      if (displayAmps === '') displayAmps = '0';
    }
    return { flow: displayFlow, amps: displayAmps, activeMins, wasRunning };
  };

  const getRowTotalFlow = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    pumps.forEach((pump) => {
      const pDisp = getPumpDisplayValues(row, pump);
      if (pDisp.flow !== '') {
        const val = parseFloat(pDisp.flow);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const getRowTotalAmps = (row: DailySheetRow) => {
    let total = 0;
    let hasAnyValue = false;
    pumps.forEach((pump) => {
      const pDisp = getPumpDisplayValues(row, pump);
      if (pDisp.amps !== '') {
        const val = parseFloat(pDisp.amps);
        if (!isNaN(val)) { total += val; hasAnyValue = true; }
      }
    });
    return hasAnyValue ? total.toFixed(1).replace(/\.0$/, '') : '0';
  };

  const formatMinutesToArabic = (totalMinutes: number) => {
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    if (hours === 0 && mins === 0) return 'لم تعمل';
    if (hours === 0) return `${mins} دقيقة`;
    if (mins === 0) return `${hours} ساعة`;
    return `${hours} ساعة و ${mins} دقيقة`;
  };

  const isTimestampOnSelectedDate = (timestamp: number, dateStr: string) => {
    const eventDate = new Date(timestamp);
    const y = eventDate.getFullYear();
    const m = String(eventDate.getMonth() + 1).padStart(2, '0');
    const d = String(eventDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}` === dateStr;
  };

  const getEventDetails = (e: PumpEvent) => {
    const formatDateTimeLocal = (timestamp: number) => {
      const d = new Date(timestamp);
      return d.toLocaleString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    };

    if (e.type === 'add') {
      return { startTime: formatDateTimeLocal(e.timestamp), stopTime: '—', duration: 'إضافة طلمبة عكرة جديدة' };
    }
    if (e.type === 'delete') {
      return { startTime: '—', stopTime: formatDateTimeLocal(e.timestamp), duration: 'إزالة طلمبة عكرة' };
    }
    if (e.type === 'stop') {
      const matchingStart = events.find(startEvent => startEvent.pumpId === e.pumpId && startEvent.type === 'start' && startEvent.timestamp < e.timestamp);
      const startTimeStr = matchingStart ? formatDateTimeLocal(matchingStart.timestamp) : '—';
      const stopTimeStr = formatDateTimeLocal(e.timestamp);
      let durationStr = '—';
      if (matchingStart) {
        const diffMs = e.timestamp - matchingStart.timestamp;
        const totalSeconds = diffMs / 1000;
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة` : (mins > 0 ? `${mins} دقيقة` : `أقل من دقيقة`);
      }
      return { startTime: startTimeStr, stopTime: stopTimeStr, duration: durationStr };
    } else {
      const matchingStop = [...events].reverse().find(stopEvent => stopEvent.pumpId === e.pumpId && stopEvent.type === 'stop' && stopEvent.timestamp > e.timestamp);
      const startTimeStr = formatDateTimeLocal(e.timestamp);
      const stopTimeStr = matchingStop ? formatDateTimeLocal(matchingStop.timestamp) : 'قيد التشغيل حالياً';
      let durationStr = '—';
      if (matchingStop) {
        const diffMs = matchingStop.timestamp - e.timestamp;
        const totalSeconds = diffMs / 1000;
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة` : (mins > 0 ? `${mins} دقيقة` : `أقل من دقيقة`);
      } else {
        const pump = pumps.find(p => p.id === e.pumpId);
        if (pump && pump.status === 'running') {
          const diffMs = Date.now() - e.timestamp;
          const totalSeconds = diffMs / 1000;
          const hrs = Math.floor(totalSeconds / 3600);
          const mins = Math.floor((totalSeconds % 3600) / 60);
          durationStr = hrs > 0 ? `${hrs} ساعة و ${mins} دقيقة (نشط)` : (mins > 0 ? `${mins} دقيقة (نشط)` : `أقل من دقيقة (نشط)`);
        }
      }
      return { startTime: startTimeStr, stopTime: stopTimeStr, duration: durationStr };
    }
  };

  const handleCellChange = async (rowIndex: number, field: keyof DailySheetRow, value: string) => {
    if (!dailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...dailySheet.rows];
      updatedRows[rowIndex] = { ...updatedRows[rowIndex], [field]: value };
      setDailySheet({ ...dailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'daily_sheets', selectedDate), { dateStr: selectedDate, rows: updatedRows });
      
      let fieldLabel: string = field;
      if (field === 'voltage') fieldLabel = 'الجهد الكهربائي';
      else if (field === 'notes') fieldLabel = 'الملاحظات';
      else if (field === 'totalFlow') fieldLabel = 'إجمالي التصرف';
      else if (field === 'ampPhase1') fieldLabel = 'أمبير فازة ١';
      else if (field === 'ampPhase2') fieldLabel = 'أمبير فازة ٢';
      else if (field === 'ampPhase3') fieldLabel = 'أمبير فازة ٣';
      logUserActivity('edit', 'التقرير اليومي', `تعديل حقل (${fieldLabel}) في الساعة رقم (${rowIndex + 1}) لتصبح القيمة: ${value}`);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حفظ التعديل: ${e.message || e}`);
    }
  };

  const handlePumpCellChange = async (rowIndex: number, pumpId: string, field: 'flow' | 'amps', value: string) => {
    if (!dailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...dailySheet.rows];
      const r = updatedRows[rowIndex];
      const currentPumpsData = r.pumpsData || {};
      const currentPumpData = currentPumpsData[pumpId] || { flow: '', amps: '' };
      const newPumpsData = { ...currentPumpsData, [pumpId]: { ...currentPumpData, [field]: value } };
      updatedRows[rowIndex] = { ...r, pumpsData: newPumpsData };
      setDailySheet({ ...dailySheet, rows: updatedRows });
      await setDoc(doc(db, 'stations', selectedStationId, 'daily_sheets', selectedDate), { dateStr: selectedDate, rows: updatedRows });
      
      const pumpObj = pumps.find(p => p.id === pumpId);
      const pumpDisplayName = pumpObj ? pumpObj.name : `طلمبة ${pumpId}`;
      const fieldLabel = field === 'flow' ? 'التصرف' : 'الامبير';
      logUserActivity('edit', 'التقرير اليومي', `تعديل حقل (${fieldLabel}) لـ (${pumpDisplayName}) في الساعة رقم (${rowIndex + 1}) لتصبح القيمة: ${value}`);
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء حفظ تعديل بيانات الطلمبة العكرة: ${e.message || e}`);
    }
  };

  const handleAutoFillFromEvents = async () => {
    if (!dailySheet) return;
    try {
      setErrorMessage('');
      const updatedRows = [...dailySheet.rows];
      let updatedCount = 0;
      updatedRows.forEach((row, rowIndex) => {
        const currentPumpsData = row.pumpsData || {};
        const newPumpsData = { ...currentPumpsData };
        let rowChanged = false;
        let rowVoltage = row.voltage || '';
        if (rowVoltage === '' || rowVoltage === '0') {
          rowVoltage = (Math.floor(Math.random() * (410 - 365 + 1)) + 365).toString();
          rowChanged = true;
        }
        pumps.forEach(pump => {
          const activeMins = getPumpActiveMinutesInInterval(pump.id, row.hourLabel);
          const wasRunning = activeMins > 0;
          const pData = { ...(newPumpsData[pump.id] || { flow: '', amps: '' }) };
          if (wasRunning) {
            const targetFlow = pump.discharge !== null && pump.discharge !== undefined ? pump.discharge.toString() : '';
            const targetAmps = pump.amperage !== null && pump.amperage !== undefined ? pump.amperage.toString() : '';
            if (pData.flow === '' || pData.flow === '0') { pData.flow = targetFlow; rowChanged = true; }
            if (pData.amps === '' || pData.amps === '0') { pData.amps = targetAmps; rowChanged = true; }
          } else {
            if (pData.flow !== '0' || pData.amps !== '0') { pData.flow = '0'; pData.amps = '0'; rowChanged = true; }
          }
          if (rowChanged) newPumpsData[pump.id] = pData;
        });
        if (rowChanged) {
          updatedRows[rowIndex] = { ...row, voltage: rowVoltage, pumpsData: newPumpsData };
          updatedCount++;
        }
      });
      if (updatedCount > 0) {
        setDailySheet({ ...dailySheet, rows: updatedRows });
        await setDoc(doc(db, 'stations', selectedStationId, 'daily_sheets', selectedDate), { dateStr: selectedDate, rows: updatedRows });
        logUserActivity('edit', 'التقرير اليومي', `ملء ومزامنة التقرير اليومي تلقائياً من سجل الأحداث لتاريخ ${selectedDate}`);
      }
    } catch (e: any) {
      setErrorMessage(`حدث خطأ أثناء المزامنة التلقائية: ${e.message || e}`);
    }
  };

  const handleExportDailySheetCsv = () => {
    if (!dailySheet) return;
    const rows: string[][] = [];
    rows.push(['بيان مخطط التشغيل اليومي لرافع / محطة المياه']);
    rows.push(['التاريخ:', selectedDate]);
    if (stationName) rows.push(['اسم المحطة:', stationName]);
    if (operator) rows.push(['مدير المحطة:', operator]);
    rows.push([]);
    const headerRow: string[] = ['الساعة', 'التصرف الكلي (ل/ث)', 'فولت (V)', 'اللوحة - امبير وجه 1', 'اللوحة - امبير وجه 2', 'اللوحة - امبير وجه 3'];
    pumps.forEach(p => {
      headerRow.push(`${p.name} - تصرف (ل/ث)`);
      headerRow.push(`${p.name} - أمبير (A)`);
    });
    headerRow.push('ملاحظات التشغيل');
    rows.push(headerRow);
    dailySheet.rows.forEach(r => {
      const rowData = [r.hourLabel, getRowTotalFlow(r) || '0', r.voltage || '', getRowTotalAmps(r) || '0', getRowTotalAmps(r) || '0', getRowTotalAmps(r) || '0'];
      pumps.forEach(p => {
        const pDisp = getPumpDisplayValues(r, p);
        rowData.push(pDisp.flow || '');
        rowData.push(pDisp.amps || '');
      });
      rowData.push(r.notes || '');
      rows.push(rowData);
    });
    const csvContent = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `مخطط_التشغيل_اليومي_${stationName || 'المحطة'}_${selectedDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const rows: string[][] = [];
    if (stationName) rows.push(['المحطة / الرافع:', stationName]);
    if (operator) rows.push(['مدير المحطة الحالي:', operator]);
    rows.push([]);
    rows.push(['اسم الطلمبة', 'الحدث', 'ساعة التشغيل', 'ساعة التوقف', 'اجمالي ساعات التشغيل', 'مدير المحطة', 'الملاحظات']);
    const sortedEvents = [...events].sort((a, b) => b.timestamp - a.timestamp);
    sortedEvents.forEach(e => {
      const details = getEventDetails(e);
      rows.push([e.pumpName, e.type === 'start' ? 'تشغيل' : 'إيقاف', details.startTime, details.stopTime, details.duration, e.operator || '', e.note || '']);
    });
    const csvContent = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `سجل_أحداث_تشغيل_${stationName || 'المحطة'}_${selectedDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = async () => {
    setIsExportingPdf(true);
    try {
      await exportElementToPdf({
        elementId: 'hourlySection',
        filename: `بيان_التشغيل_اليومي_${stationName || 'المحطة'}_${selectedDate}.pdf`,
        orientation: 'landscape',
      });
    } catch {
      if (isEmbedded) {
        setShowPdfModal(true);
      } else {
        setErrorMessage("⚠️ عذراً، فشل تصدير ملف PDF تلقائياً.");
      }
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportShiftsPDF = async () => {
    setIsExportingPdf(true);
    try {
      await exportElementToPdf({
        elementId: 'printableShiftsReport',
        filename: `جدول_الورديات_الشهري_${stationName || 'المحطة'}_${selectedMonth}.pdf`,
        orientation: 'landscape',
      });
    } catch {
      if (isEmbedded) {
        setShowPdfModal(true);
      } else {
        setErrorMessage("⚠️ عذراً، فشل تصدير جدول الورديات كملف PDF.");
      }
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleAddStation = async () => {
    const name = newStationName.trim();
    if (!name) return;

    try {
      setErrorMessage('');
      const stationId = 'station-' + uid();
      await setDoc(doc(db, 'stations', stationId), {
        id: stationId,
        name: name,
        operator: 'مشغل جديد',
        createdAt: Date.now()
      });

      setSelectedStationId(stationId);
      localStorage.setItem('selectedStationId', stationId);
      setShowAddStationModal(false);
      setNewStationName('');
      setIsStationSelectorOpen(false);
    } catch (e: any) {
      console.error("Error adding station:", e);
      setErrorMessage(`حدث خطأ أثناء إضافة محطة جديدة: ${e.message || e}`);
    }
  };

  const handleDeleteStation = async (station: Station) => {
    if (stations.length <= 1) {
      setErrorMessage("⚠️ لا يمكن حذف المحطة الوحيدة المتاحة.");
      return;
    }

    try {
      setErrorMessage('');
      await deleteDoc(doc(db, 'stations', station.id));
      
      const remaining = stations.filter(s => s.id !== station.id);
      if (remaining.length > 0) {
        setSelectedStationId(remaining[0].id);
        localStorage.setItem('selectedStationId', remaining[0].id);
      }
      
      setShowDeleteStationModal(null);
      setIsStationSelectorOpen(false);
    } catch (e: any) {
      console.error("Error deleting station:", e);
      setErrorMessage(`حدث خطأ أثناء حذف المحطة: ${e.message || e}`);
    }
  };

  const handleSaveStationEdit = async () => {
    if (!showEditStationModal) return;
    const name = editStationName.trim();
    if (!name) {
      setErrorMessage("⚠️ يرجى إدخال اسم محطة صالح.");
      return;
    }

    try {
      setErrorMessage('');
      await updateDoc(doc(db, 'stations', showEditStationModal.id), {
        name: name,
        operator: editStationOperator.trim() || '—'
      });

      if (selectedStationId === showEditStationModal.id) {
        setStationName(name);
        setOperator(editStationOperator.trim());
      }

      setShowEditStationModal(null);
      setIsStationSelectorOpen(false);

      if ((window as any).logUserActivity) {
        (window as any).logUserActivity?.('update', 'إعدادات المحطة', `تم تعديل اسم المحطة إلى (${name}) بنجاح`);
      }
    } catch (e: any) {
      console.error("Error updating station:", e);
      setErrorMessage(`حدث خطأ أثناء تعديل بيانات المحطة: ${e.message || e}`);
    }
  };

  const filteredEvents = events.filter(e => {
    const matchPump = filterPumpId === 'all' || e.pumpId === filterPumpId;
    const searchLower = searchQuery.toLowerCase();
    return matchPump && (!searchLower || e.note.toLowerCase().includes(searchLower) || e.operator.toLowerCase().includes(searchLower) || e.pumpName.toLowerCase().includes(searchLower));
  });

  const renderOdometer = (seconds: number, compact = false) => {
    const hours = seconds / 3600;
    const [intPart, decPart] = hours.toFixed(1).split('.');
    return (
      <div className={`flex items-center gap-[1.5px] bg-slate-900 border border-slate-700 rounded-md shadow-inner w-fit font-mono tabular-nums ${compact ? 'px-1.5 py-0.5 text-[11px]' : 'p-1 text-sm'}`} style={{ direction: 'ltr' }}>
        {intPart.padStart(5, '0').split('').map((char, idx) => (
          <span key={idx} className={`bg-slate-800 text-emerald-300 text-center font-bold rounded-[2px] border-r border-slate-950/60 ${compact ? 'w-[12px] text-[10px]' : 'w-[15px] text-[13px]'}`}>{char}</span>
        ))}
        <span className="text-slate-400 font-bold self-end pb-0.5 px-0.5">.</span>
        <span className={`bg-slate-800 text-rose-400 text-center font-bold rounded-[2px] ${compact ? 'w-[12px] text-[10px]' : 'w-[15px] text-[13px]'}`}>{decPart}</span>
        <span className={`text-slate-300 font-sans self-center pl-1 pr-0.5 select-none ${compact ? 'text-[9px]' : 'text-[10px]'}`}>س</span>
      </div>
    );
  };

  const commitStationNameDraft = async () => {
    const trimmed = stationNameDraft.trim();
    if (!trimmed) {
      setStationNameDraft(stationName);
      return;
    }
    if (trimmed === stationName) return;
    try {
      setStationName(trimmed);
      await updateDoc(doc(db, 'stations', selectedStationId), { name: trimmed });
      logUserActivity('update', 'إعدادات المحطة', `تعديل اسم المحطة إلى (${trimmed})`);
    } catch (e: any) {
      setStationNameDraft(stationName);
      setErrorMessage(`تعذر تحديث اسم المحطة: ${e.message || e}`);
    }
  };

  const commitOperatorDraft = async () => {
    const trimmed = operatorDraft.trim();
    if (trimmed === operator) return;
    try {
      setOperator(trimmed);
      await updateDoc(doc(db, 'stations', selectedStationId), { operator: trimmed });
    } catch (e: any) {
      setOperatorDraft(operator);
      setErrorMessage(`تعذر تحديث اسم مدير المحطة: ${e.message || e}`);
    }
  };

  if (!currentUser) {
    return (
      <>
        {errorMessage && (
          <div className="fixed top-3 left-3 right-3 bg-red-50 border border-red-300 text-red-800 px-3 py-2 rounded-lg z-50 flex justify-between items-center text-xs shadow-md max-w-md mx-auto no-print">
            <span>{errorMessage}</span>
            <button onClick={() => setErrorMessage('')} className="text-red-700 font-bold px-2 py-0.5 text-[11px] bg-red-100 rounded cursor-pointer">إغلاق</button>
          </div>
        )}
        <LoginScreen
          selectedStationId={selectedStationId}
          setSelectedStationId={setSelectedStationId}
          stations={stations}
          users={users}
          stationsLoaded={stationsLoaded}
          onLogin={handleLogin}
          setErrorMessage={setErrorMessage}
          logoUrl={logoUrl}
        />
      </>
    );
  }

  const runningRawPumpsCount = pumps.filter(p => p.status === 'running').length;

  const rawNavGroups: Array<{
    id: string;
    title: string;
    items: Array<{ id: TabPermissionKey; label: string; icon: any; count?: string }>;
  }> = [
    {
      id: 'reports',
      title: 'التقارير والمناوبات',
      items: [
        { id: 'report', label: 'التقرير اليومي', icon: Activity },
        { id: 'admin_report', label: 'التقرير التحليلي الشامل', icon: Building2, count: stations.length > 0 ? String(stations.length) : undefined },
        { id: 'shifts', label: 'جدول الورديات', icon: Calendar },
      ]
    },
    {
      id: 'operations',
      title: 'منظومات التشغيل والمحطة',
      items: [
        { id: 'control', label: 'الطلمبات العكرة', icon: Droplet, count: pumps.length > 0 ? `${runningRawPumpsCount}/${pumps.length}` : undefined },
        { id: 'filtered', label: 'الطلمبات المرشحة', icon: Filter },
        { id: 'wash', label: 'طلمبات الغسيل', icon: Waves },
        { id: 'booster', label: 'عنبر الكلور', icon: Flame },
        { id: 'alum', label: 'عنبر الشبة', icon: FlaskConical },
        { id: 'treatment', label: 'الفلاتر والمعالجة', icon: Layers },
      ]
    },
    {
      id: 'admin',
      title: 'الإدارة والنظام',
      items: [
        { id: 'users', label: 'المستخدمين', icon: User, count: users.length > 0 ? String(users.length) : undefined },
        { id: 'permissions', label: 'الصلاحيات', icon: ShieldCheck },
        { id: 'logs', label: 'سجل النشاطات', icon: Sliders, count: events.length > 0 ? String(events.length) : undefined },
        { id: 'backup', label: 'النسخ والاسترجاع', icon: Database },
      ]
    }
  ];

  const normalizedSidebarSearch = sidebarSearch.trim().toLowerCase();

  const navGroups = rawNavGroups
    .map(group => ({
      ...group,
      items: group.items.filter(
        item =>
          userPermissions.tabs[item.id] &&
          (!normalizedSidebarSearch ||
            item.label.toLowerCase().includes(normalizedSidebarSearch) ||
            group.title.toLowerCase().includes(normalizedSidebarSearch))
      ),
    }))
    .filter(group => group.items.length > 0);

  const allAllowedItems = rawNavGroups
    .flatMap(g => g.items)
    .filter(item => userPermissions.tabs[item.id]);

  const activeTabLabel =
    allAllowedItems.find(i => i.id === activeTab)?.label || 'لوحة التشغيل';

  const mobilePriorityOrder: TabPermissionKey[] = [
    'report',
    'control',
    'filtered',
    'treatment',
    'wash',
    'booster',
    'alum',
    'shifts',
  ];
  const mobileBottomNavItems = (() => {
    const picked: typeof allAllowedItems = [];
    for (const id of mobilePriorityOrder) {
      const found = allAllowedItems.find(item => item.id === id);
      if (found && !picked.some(p => p.id === found.id)) {
        picked.push(found);
      }
      if (picked.length === 4) break;
    }
    if (picked.length < 4) {
      for (const item of allAllowedItems) {
        if (!picked.some(p => p.id === item.id)) {
          picked.push(item);
        }
        if (picked.length === 4) break;
      }
    }
    return picked;
  })();

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroups(prev => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  return (
    <div className="min-h-[100dvh] bg-bg text-text-main flex flex-col" id="appRoot" dir="rtl">
      {/* Compact Institutional Top Bar */}
      <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 sticky top-0 z-40 no-print" id="mainHeader">
        <div className="max-w-[1640px] mx-auto px-2 sm:px-4 h-13 sm:h-14 flex items-center justify-between gap-1.5 sm:gap-3">
          {/* Zone 1: Menu toggle + Logo + Title */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0 transition-colors"
              aria-label="القائمة الجانبية"
              aria-expanded={isMobileSidebarOpen}
            >
              {isMobileSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <BrandMark
              variant="header"
              logoUrl={logoUrl}
              subtitle={`منظومة التشغيل الرقمية · ${activeTabLabel}`}
            />
          </div>

          {/* Zone 2: Green Station Highlight Bar & Selector */}
          <div className="relative flex items-center gap-1.5 sm:gap-2 shrink-0">
            {userPermissions.actions.switchStations ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsStationSelectorOpen(!isStationSelectorOpen)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 px-2 sm:px-3 min-h-[40px] sm:min-h-0 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center gap-1 sm:gap-2 cursor-pointer transition-colors shadow-xs whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5 text-emerald-100 shrink-0" />
                  <span className="max-w-[82px] sm:max-w-[200px] truncate">{stationName || 'المحطة الرئيسية'}</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-emerald-100 transition-transform duration-150 shrink-0 ${isStationSelectorOpen ? 'rotate-180' : ''}`} />
                </button>

                {isStationSelectorOpen && (
                  <div className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:left-0 top-[56px] sm:top-full mt-1 sm:mt-1.5 bg-white border border-emerald-200 rounded-xl shadow-xl z-50 overflow-hidden py-1 sm:w-72">
                    <div className="px-3 py-2 sm:py-1.5 bg-emerald-50 border-b border-emerald-100 text-[11px] sm:text-[10px] font-bold text-emerald-800 flex justify-between items-center">
                      <span>اختر المحطة ({stations.length})</span>
                      <span className="truncate max-w-[140px]">المدير: {operator || '—'}</span>
                    </div>
                    <div className="max-h-[55dvh] sm:max-h-[240px] overflow-y-auto">
                      {stations.map(st => (
                        <div
                          key={st.id}
                          className={`w-full px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-right flex items-center justify-between text-xs transition-colors cursor-pointer ${
                            selectedStationId === st.id
                              ? 'bg-emerald-50 text-emerald-800 font-bold'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                          onClick={() => {
                            setSelectedStationId(st.id);
                            localStorage.setItem('selectedStationId', st.id);
                            setIsStationSelectorOpen(false);
                          }}
                        >
                          <div className="flex flex-col min-w-0 pr-1">
                            <span className="font-bold truncate">{st.name}</span>
                            <span className="text-[10px] text-slate-500 truncate">المدير: {st.operator || '—'}</span>
                          </div>
                          {userPermissions.actions.editStationInfo && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShowEditStationModal(st);
                                  setEditStationName(st.name);
                                  setEditStationOperator(st.operator || '');
                                }}
                                className="text-slate-500 hover:text-sky-700 p-2 sm:p-1 rounded hover:bg-slate-100 cursor-pointer"
                                title="تعديل بيانات المحطة"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {stations.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShowDeleteStationModal(st);
                                  }}
                                  className="text-slate-400 hover:text-red-600 p-2 sm:p-1 rounded hover:bg-red-50 cursor-pointer"
                                  title="حذف المحطة"
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    {userPermissions.actions.editStationInfo && (
                      <div className="border-t border-slate-100 mt-1 pt-1 px-1.5">
                        <button
                          type="button"
                          onClick={() => setShowAddStationModal(true)}
                          className="w-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          إضافة محطة جديدة
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-emerald-600 text-white border border-emerald-700 px-2 sm:px-3 min-h-[40px] sm:min-h-0 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center gap-1.5 shadow-xs whitespace-nowrap">
                <MapPin className="w-3.5 h-3.5 text-emerald-100 shrink-0" />
                <span className="max-w-[90px] sm:max-w-[180px] truncate">{stationName || 'المحطة الرئيسية'}</span>
              </div>
            )}
          </div>

          {/* Zone 3: Quick Info & Primary Actions */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="hidden xl:flex items-center gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
              <User className="w-3.5 h-3.5 text-sky-700" />
              <span className="font-bold text-slate-900">{currentUser?.name}</span>
              <span className="text-slate-300">|</span>
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span className="font-mono font-semibold tabular-nums">{new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>

            {userPermissions.actions.emergencyShutdown && (
              <button
                type="button"
                onClick={() => {
                  setShutdownSuccessMessage(null);
                  setShutdownReason('');
                  setShowShutdownModal(true);
                }}
                className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 px-2 sm:px-2.5 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-lg cursor-pointer flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                title="إيقاف طارئ للمحطة بالكامل"
              >
                <Power className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden md:inline">إيقاف طارئ</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 text-slate-700 hover:text-red-700 bg-slate-100 hover:bg-red-50 px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 cursor-pointer flex items-center justify-center gap-1.5 transition-colors text-xs font-bold whitespace-nowrap"
              title="تسجيل خروج"
            >
              <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>

        {/* Compact Institutional Station Green Ribbon (Desktop sticky sub-header) */}
        <div className="hidden lg:block bg-emerald-50/90 border-t border-emerald-200/80 px-3 sm:px-4 py-1.5">
          <div className="max-w-[1640px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-emerald-950">
              <span className="font-bold flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0"></span>
                المحطة الحالية:
                <strong className="text-emerald-800 font-extrabold">{stationName || 'المحطة الرئيسية'}</strong>
              </span>
              <span className="text-emerald-300 hidden sm:inline">·</span>
              <span className="text-emerald-900 font-semibold hidden sm:inline">
                مدير المحطة: <strong>{operator || 'لم يحدد'}</strong>
              </span>
              <span className="text-emerald-300 hidden md:inline">·</span>
              <span className="text-emerald-800 text-[11px] hidden md:inline">
                المستخدم: <strong>{currentUser?.name}</strong> ({currentUser?.role === 'admin' ? 'مدير النظام' : 'مشغل وردية'})
              </span>
            </div>

            {userPermissions.actions.editStationInfo && (
              <div className="hidden sm:flex items-center gap-1.5">
                <input
                  id="stationInput"
                  type="text"
                  value={stationNameDraft}
                  placeholder="اسم المحطة"
                  onChange={(e) => setStationNameDraft(e.target.value)}
                  onBlur={commitStationNameDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  title="تعديل سريع لاسم المحطة (اضغط Enter للحفظ)"
                  className="bg-white border border-emerald-300 text-slate-900 px-2 py-0.5 rounded text-[11px] font-bold outline-none focus:border-emerald-600 w-36 sm:w-44"
                />
                <input
                  id="operatorInput"
                  type="text"
                  value={operatorDraft}
                  placeholder="مدير المحطة"
                  onChange={(e) => setOperatorDraft(e.target.value)}
                  onBlur={commitOperatorDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  title="تعديل سريع لاسم المدير (اضغط Enter للحفظ)"
                  className="bg-white border border-emerald-300 text-slate-900 px-2 py-0.5 rounded text-[11px] font-bold outline-none focus:border-emerald-600 w-28 sm:w-36"
                />
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace: Interactive Institutional Sidebar + Main Viewport */}
      <div className="flex-1 max-w-[1640px] w-full mx-auto flex relative">
        {/* Mobile Backdrop */}
        {isMobileSidebarOpen && (
          <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px] z-30 lg:hidden no-print transition-opacity"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
        )}

        {/* Interactive Institutional Navigation Sidebar */}
        <aside
          id="mainSidebar"
          onMouseLeave={() => setHoveredNavTooltip(null)}
          className={`fixed lg:sticky top-0 lg:top-[89px] right-0 h-[100dvh] lg:h-[calc(100vh-89px)] bg-white border-l border-slate-200 z-50 lg:z-20 shrink-0 flex flex-col transition-all duration-200 no-print ${
            isSidebarCollapsed ? 'w-72 sm:w-64 lg:w-[72px]' : 'w-72 sm:w-64'
          } ${
            isMobileSidebarOpen ? 'translate-x-0 shadow-2xl' : 'translate-x-full lg:translate-x-0'
          }`}
        >
          {/* Sidebar Header + Collapse Toggle */}
          <div
            className={`flex items-center border-b border-slate-100 px-3 py-2.5 shrink-0 ${
              isSidebarCollapsed ? 'justify-between lg:justify-center' : 'justify-between'
            }`}
          >
            <div className={`flex items-center gap-2 min-w-0 ${isSidebarCollapsed ? 'lg:hidden' : ''}`}>
              <span className="w-2 h-2 rounded-full bg-sky-600 shrink-0"></span>
              <span className="text-xs font-black text-slate-800 truncate">
                الأقسام والشاشات
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(false)}
                className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="إغلاق القائمة"
              >
                <X className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSidebarCollapsed(prev => !prev);
                  setHoveredNavTooltip(null);
                }}
                className="hidden lg:flex p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-200 text-slate-600 hover:text-sky-700 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                title={isSidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
                aria-label={isSidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
                aria-expanded={!isSidebarCollapsed}
              >
                {isSidebarCollapsed ? (
                  <PanelRightOpen className="w-4 h-4" />
                ) : (
                  <PanelRightClose className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Interactive Sidebar Quick Search (Hidden when desktop collapsed) */}
          <div className={`px-2.5 pt-2.5 pb-1 shrink-0 ${isSidebarCollapsed ? 'lg:hidden' : ''}`}>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="بحث سريع في الشاشات..."
                className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-sky-500 rounded-lg pr-8 pl-7 py-2 lg:py-1.5 min-h-[40px] lg:min-h-0 text-sm lg:text-[11px] font-semibold text-slate-800 outline-none transition-colors"
              />
              {sidebarSearch && (
                <button
                  type="button"
                  onClick={() => setSidebarSearch('')}
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                  aria-label="مسح البحث"
                >
                  <X className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Interactive Navigation Groups */}
          <div className={`flex-1 overflow-y-auto space-y-2.5 ${isSidebarCollapsed ? 'p-2.5 lg:p-2' : 'p-2.5'}`}>
            {navGroups.length === 0 ? (
              <div className="text-center py-6 px-2 text-[11px] text-slate-400 font-semibold">
                لا توجد شاشات مطابقة لـ "{sidebarSearch}"
              </div>
            ) : (
              navGroups.map((group) => {
                const isGroupCollapsed = Boolean(collapsedGroups[group.id]) && !normalizedSidebarSearch;
                return (
                  <div key={group.id} className="space-y-1">
                    {/* Collapsible Group Header (expanded mode) */}
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse(group.id)}
                      className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[10px] font-extrabold text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer ${
                        isSidebarCollapsed ? 'lg:hidden' : ''
                      }`}
                    >
                      <span className="truncate">{group.title}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        <span className="text-[9px] font-mono text-slate-400 tabular-nums">{group.items.length}</span>
                        <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform duration-150 ${isGroupCollapsed ? 'rotate-90' : ''}`} />
                      </span>
                    </button>

                    {/* Divider for desktop collapsed mode */}
                    {isSidebarCollapsed && (
                      <div className="hidden lg:block border-t border-slate-100 my-1 mx-1" />
                    )}

                    {(!isGroupCollapsed || isSidebarCollapsed) && (
                      <nav className={`space-y-0.5 ${isGroupCollapsed ? 'hidden lg:block' : ''}`}>
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          const isActive = activeTab === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              title={isSidebarCollapsed ? item.label : undefined}
                              onMouseEnter={(e) => {
                                if (!isSidebarCollapsed) return;
                                const rect = e.currentTarget.getBoundingClientRect();
                                setHoveredNavTooltip({
                                  label: item.label,
                                  count: item.count,
                                  top: rect.top + rect.height / 2,
                                });
                              }}
                              onMouseLeave={() => {
                                if (isSidebarCollapsed) setHoveredNavTooltip(null);
                              }}
                              onClick={() => {
                                setActiveTab(item.id);
                                setIsMobileSidebarOpen(false);
                                setHoveredNavTooltip(null);
                              }}
                              className={`group relative w-full flex items-center justify-between gap-2 px-2.5 py-2.5 lg:py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap min-h-[44px] lg:min-h-[38px] ${
                                isSidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
                              } ${
                                isActive
                                  ? 'bg-sky-50 text-sky-900 border border-sky-200 shadow-2xs'
                                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                              }`}
                            >
                              {isActive && (
                                <span
                                  className="absolute right-0 top-1.5 bottom-1.5 w-[3px] rounded-l bg-sky-600"
                                  aria-hidden="true"
                                />
                              )}
                              <div className={`flex items-center gap-2.5 min-w-0 ${isSidebarCollapsed ? 'lg:justify-center' : ''}`}>
                                <Icon className={`w-4 h-4 shrink-0 transition-colors ${isActive ? 'text-sky-700' : 'text-slate-400 group-hover:text-slate-700'}`} />
                                <span className={`truncate ${isSidebarCollapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                              </div>
                              {item.count !== undefined && (
                                <span
                                  className={`text-[10px] font-mono font-bold tabular-nums shrink-0 ${
                                    isSidebarCollapsed ? 'lg:hidden' : ''
                                  } ${
                                    isActive ? 'text-sky-700' : 'text-slate-400 group-hover:text-slate-600'
                                  }`}
                                >
                                  {item.count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </nav>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Sidebar Footer: Operator & Database Status Card */}
          <div className="border-t border-slate-200 p-2.5 pb-safe bg-slate-50/80 shrink-0">
            <div className={`flex items-center gap-2 ${isSidebarCollapsed ? 'lg:justify-center' : 'justify-between'}`}>
              <div className={`flex items-center gap-2 min-w-0 ${isSidebarCollapsed ? 'lg:hidden' : ''}`}>
                <div className="w-8 h-8 rounded-lg bg-sky-700 text-white flex items-center justify-center text-xs font-black shrink-0">
                  {currentUser?.name?.trim().charAt(0) || 'م'}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold text-slate-900 truncate">{currentUser?.name}</p>
                  <p className="text-[10px] text-slate-500 font-semibold truncate flex items-center gap-1">
                    <Cloud className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{stationName || 'متصل بقاعدة البيانات'}</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="تسجيل خروج"
                className="min-h-[40px] min-w-[40px] lg:min-h-0 lg:min-w-0 p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-500 hover:text-red-700 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>

        {/* Collapsed Sidebar Floating RTL Tooltip */}
        {isSidebarCollapsed && hoveredNavTooltip && (
          <div
            className="hidden lg:flex fixed z-50 pointer-events-none items-center gap-2 bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg shadow-lg whitespace-nowrap"
            style={{
              right: '82px',
              top: `${hoveredNavTooltip.top}px`,
              transform: 'translateY(-50%)',
            }}
          >
            <span>{hoveredNavTooltip.label}</span>
            {hoveredNavTooltip.count && (
              <span className="text-[10px] font-mono text-sky-300 tabular-nums">{hoveredNavTooltip.count}</span>
            )}
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 p-2.5 sm:p-4 pb-24 lg:pb-4 space-y-3">
          {/* Non-sticky Mobile Station & Quick-Edit Strip (Visible on <lg) */}
          <div className="lg:hidden bg-emerald-50/90 border border-emerald-200/80 rounded-xl p-2.5 space-y-2 no-print">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-emerald-950">
              <span className="font-bold flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0"></span>
                <span className="truncate">
                  المحطة: <strong className="text-emerald-800 font-extrabold">{stationName || 'المحطة الرئيسية'}</strong>
                </span>
              </span>
              <span className="text-emerald-900 font-semibold text-[11px] truncate">
                المدير: <strong>{operator || 'لم يحدد'}</strong>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-800">
              <span className="truncate">
                المستخدم: <strong>{currentUser?.name}</strong> ({currentUser?.role === 'admin' ? 'مدير النظام' : 'مشغل وردية'})
              </span>
              <span className="text-sky-800 font-extrabold shrink-0">{activeTabLabel}</span>
            </div>

            {userPermissions.actions.editStationInfo && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-emerald-200/70">
                <input
                  type="text"
                  value={stationNameDraft}
                  placeholder="تعديل اسم المحطة"
                  aria-label="تعديل اسم المحطة"
                  onChange={(e) => setStationNameDraft(e.target.value)}
                  onBlur={commitStationNameDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  className="bg-white border border-emerald-300 text-slate-900 px-2.5 py-2 min-h-[40px] rounded-lg text-sm sm:text-xs font-bold outline-none focus:border-emerald-600 w-full"
                />
                <input
                  type="text"
                  value={operatorDraft}
                  placeholder="تعديل اسم مدير المحطة"
                  aria-label="تعديل اسم مدير المحطة"
                  onChange={(e) => setOperatorDraft(e.target.value)}
                  onBlur={commitOperatorDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  className="bg-white border border-emerald-300 text-slate-900 px-2.5 py-2 min-h-[40px] rounded-lg text-sm sm:text-xs font-bold outline-none focus:border-emerald-600 w-full"
                />
              </div>
            )}
          </div>

          {errorMessage && (
            <div id="errorBanner" className="bg-red-50 border border-red-300 text-red-800 px-3 py-2 rounded-lg flex justify-between items-center text-xs no-print">
              <span className="font-semibold">{errorMessage}</span>
              <button onClick={() => setErrorMessage('')} className="text-red-700 font-bold px-2 py-0.5 text-[11px] bg-red-100 rounded cursor-pointer">إغلاق</button>
            </div>
          )}

          {shutdownSuccessMessage && (
            <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-3 py-2.5 rounded-lg flex justify-between items-start text-xs no-print" dir="rtl">
              <div>
                <h4 className="font-bold mb-0.5 text-emerald-800 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  تم إيقاف المحطة بالكامل بنجاح
                </h4>
                <p className="text-[11px] text-emerald-700">{shutdownSuccessMessage}</p>
              </div>
              <button onClick={() => setShutdownSuccessMessage(null)} className="text-emerald-800 font-bold px-2 py-0.5 text-[11px] bg-emerald-100 rounded cursor-pointer shrink-0">إغلاق</button>
            </div>
          )}

          {activeTab === 'control' && (
            <>
              {/* 24-Hour Raw Pump Rotation Banner */}
              {!isExcludedFromPumpRotation(stationName) && (() => {
                const activeRawPump = pumps.find(p => p.status === 'running');
                const validRawPumps = pumps.filter(p => p.status !== 'maintenance' && p.status !== 'out_of_service');
                const nextRawPump = activeRawPump && validRawPumps.length > 1
                  ? validRawPumps[(validRawPumps.findIndex(p => p.id === activeRawPump.id) + 1) % validRawPumps.length]
                  : validRawPumps[0];

                return (
                  <div className="bg-gradient-to-l from-sky-50 via-white to-white border border-sky-200 border-t-[3px] border-t-sky-600 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs no-print">
                    <div className="flex items-center gap-2.5">
                      <div className="bg-sky-600 text-white p-2 rounded-lg shadow-2xs shrink-0">
                        <RefreshCw className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-extrabold text-slate-900">نظام التناوب اليومي للطلمبات العكرة (24 ساعة)</span>
                          <span className="text-[11px] bg-sky-100/80 text-sky-800 border border-sky-200 px-2 py-0.5 rounded font-bold">تبديل آلي يومياً الساعة 08:00 ص</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          الطلمبة العاملة حالياً: <strong className="text-emerald-700">{activeRawPump ? activeRawPump.name : 'لا توجد طلمبة تعمل'}</strong>
                          {validRawPumps.length > 1 && nextRawPump && (
                            <span className="mr-2 text-slate-500">| التالية: <strong className="text-sky-700">{nextRawPump.name}</strong></span>
                          )}
                        </p>
                      </div>
                    </div>

                    {userPermissions.actions.rotatePumps && (
                      <button
                        onClick={async () => {
                          const res = await rotatePumpsForType(selectedStationId, 'raw');
                          if (res.success) {
                            logUserActivity('update', 'تشغيل الطلمبات العكرة', `تبديل يدوياً بالتناوب إلى: ${res.nextPumpName}`);
                          } else {
                            setErrorMessage(res.message || 'تعذر تبديل الطلمبة');
                          }
                        }}
                        className="btn bg-sky-700 hover:bg-sky-800 text-white flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 w-full sm:w-auto rounded-lg cursor-pointer transition-colors shadow-2xs whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        تبديل الطلمبة الآن
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Section 1 & 2: Dedicated Raw Water Pumps Sections (Nile Intake & Main) */}
              {(() => {
                const isNilePump = (p: Pump) => p.category === 'nile_intake' || p.isNileIntake || p.name.includes('مأخذ النيل') || p.name.includes('مأخذ نيل') || p.name.includes('نيل');
                const nilePumps = pumps.filter(isNilePump);
                const mainPumps = pumps.filter(p => !isNilePump(p));

                const renderPumpCard = (pump: Pump, isNileSection: boolean) => {
                  const isRunning = pump.status === 'running';
                  const lastEvent = events.filter(e => e.pumpId === pump.id)[0];
                  return (
                    <div
                      key={pump.id}
                      id={`pump-card-${pump.id}`}
                      className={`border rounded-xl p-3 flex flex-col justify-between transition-all ${
                        isRunning
                          ? 'bg-gradient-to-b from-emerald-50/90 via-white to-white border-emerald-300 border-t-[3px] border-t-emerald-600 shadow-xs'
                          : 'bg-gradient-to-b from-slate-100/75 via-white to-white border-slate-200 border-t-[3px] border-t-slate-400 hover:border-slate-300 shadow-2xs'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${isRunning ? 'bg-emerald-600' : 'bg-slate-400'}`}></span>
                            <input type="text" readOnly={!userPermissions.actions.editEquipmentSpecs} value={pump.name} onChange={(e) => handleRenamePump(pump.id, e.target.value)} className="pump-name bg-transparent font-extrabold text-slate-900 text-xs outline-none w-28 truncate focus:border-b focus:border-sky-600" />
                          </div>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                            isRunning
                              ? 'bg-emerald-600 text-white border-emerald-700'
                              : 'bg-slate-200/80 text-slate-700 border-slate-300/70'
                          }`}>
                            {isRunning ? 'تعمل' : 'متوقفة'}
                          </span>
                        </div>

                        <div className={`mb-2 p-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                          isRunning ? 'bg-white border-emerald-200/80' : 'bg-white border-slate-200'
                        }`}>
                          <span className="text-[10px] text-slate-600 font-bold">التشغيل:</span>
                          {renderOdometer(getPumpLiveSeconds(pump), true)}
                        </div>

                        <div className="grid grid-cols-3 gap-1 text-[11px] text-center mb-1">
                          <div className={`p-1 bg-white border rounded flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                            <span className="text-[9px] text-slate-500 font-semibold block">التصرف</span>
                            <div className="flex items-center justify-center gap-0.5">
                              <input
                                type="number"
                                step="any"
                                readOnly={!userPermissions.actions.editEquipmentSpecs}
                                value={pump.discharge ?? ''}
                                placeholder="-"
                                title={userPermissions.actions.editEquipmentSpecs ? "انقر لتعديل التصرف" : "عرض فقط"}
                                onChange={async (e) => {
                                  if (!userPermissions.actions.editEquipmentSpecs) return;
                                  const val = e.target.value === '' ? null : parseFloat(e.target.value);
                                  await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), { discharge: val });
                                  logUserActivity('edit', 'تغيير مواصفات طلمبة عكرة', `تعديل تصرف الطلمبة العكرة (${pump.name}) إلى: ${val !== null ? `${val} ل/ث` : 'فارغ'}`);
                                }}
                                className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold outline-none border-b border-slate-300 focus:border-sky-600"
                              />
                              <span className="text-slate-500 text-[9px]">ل/ث</span>
                            </div>
                          </div>

                          <div className={`p-1 bg-white border rounded flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                            <span className="text-[9px] text-slate-500 font-semibold block">الضغط</span>
                            <div className="flex items-center justify-center gap-0.5">
                              <input
                                type="number"
                                step="any"
                                readOnly={!userPermissions.actions.editEquipmentSpecs}
                                value={pump.pressure ?? ''}
                                placeholder="-"
                                title={userPermissions.actions.editEquipmentSpecs ? "انقر لتعديل الضغط" : "عرض فقط"}
                                onChange={async (e) => {
                                  if (!userPermissions.actions.editEquipmentSpecs) return;
                                  const val = e.target.value === '' ? null : parseFloat(e.target.value);
                                  await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), { pressure: val });
                                  logUserActivity('edit', 'تغيير مواصفات طلمبة عكرة', `تعديل ضغط الطلمبة العكرة (${pump.name}) إلى: ${val !== null ? `${val} بار` : 'فارغ'}`);
                                }}
                                className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold outline-none border-b border-slate-300 focus:border-sky-600"
                              />
                              <span className="text-slate-500 text-[9px]">بار</span>
                            </div>
                          </div>

                          <div className={`p-1 bg-white border rounded flex flex-col justify-between ${isRunning ? 'border-emerald-200/80' : 'border-slate-200'}`}>
                            <span className="text-[9px] text-slate-500 font-semibold block">الأمبير</span>
                            <div className="flex items-center justify-center gap-0.5">
                              <input
                                type="number"
                                step="any"
                                readOnly={!userPermissions.actions.editEquipmentSpecs}
                                value={pump.amperage ?? ''}
                                placeholder="-"
                                title={userPermissions.actions.editEquipmentSpecs ? "انقر لتعديل الأمبير" : "عرض فقط"}
                                onChange={async (e) => {
                                  if (!userPermissions.actions.editEquipmentSpecs) return;
                                  const val = e.target.value === '' ? null : parseFloat(e.target.value);
                                  await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), { amperage: val });
                                  logUserActivity('edit', 'تغيير مواصفات طلمبة عكرة', `تعديل أمبير الطلمبة العكرة (${pump.name}) إلى: ${val !== null ? `${val} أمبير` : 'فارغ'}`);
                                }}
                                className="w-9 bg-transparent text-slate-900 text-center text-[11px] font-bold outline-none border-b border-slate-300 focus:border-sky-600"
                              />
                              <span className="text-slate-500 text-[9px]">أ</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className={`flex flex-col gap-1.5 mt-2 border-t pt-2 ${isRunning ? 'border-emerald-200/60' : 'border-slate-200/70'}`}>
                        <div className="flex justify-between items-center gap-1.5">
                          {userPermissions.actions.editEquipmentSpecs ? (
                            <button
                              onClick={async () => {
                                const targetCat = isNileSection ? 'main' : 'nile_intake';
                                await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), {
                                  category: targetCat,
                                  isNileIntake: targetCat === 'nile_intake'
                                });
                                logUserActivity('update', 'تغيير قسم طلمبة', `نقل الطلمبة ${pump.name} إلى ${targetCat === 'nile_intake' ? 'قسم مأخذ النيل' : 'القسم الرئيسي'}`);
                              }}
                              className="text-[11px] sm:text-[10px] font-bold text-sky-800 hover:bg-sky-100 bg-sky-50 border border-sky-200 px-2.5 sm:px-1.5 py-1.5 sm:py-0.5 min-h-[38px] sm:min-h-0 rounded cursor-pointer transition-colors"
                              title="تغيير القسم"
                            >
                              {isNileSection ? 'نقل للرئيسي' : 'نقل لمأخذ النيل'}
                            </button>
                          ) : <span />}
                          <div className="flex gap-1.5 sm:gap-1 shrink-0">
                            {userPermissions.actions.togglePumps && (
                              <button onClick={() => handleTogglePump(pump.id)} className={`px-3 sm:px-2.5 py-1.5 sm:py-1 min-h-[38px] sm:min-h-0 text-xs sm:text-[10px] font-bold rounded flex items-center gap-1 cursor-pointer transition-colors ${isRunning ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}`}>{isRunning ? 'إيقاف' : 'تشغيل'}</button>
                            )}
                            {userPermissions.actions.addDeleteEquipment && (
                              <button onClick={() => handleDeletePump(pump.id, pump.name)} className="p-2 sm:p-1 min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer transition-colors"><Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" /></button>
                            )}
                          </div>
                        </div>
                        <div className="text-[9px] text-slate-500 truncate">
                          {lastEvent ? `${lastEvent.type === 'start' ? 'بدأ: ' : 'إيقاف: '} ${formatDateTime(lastEvent.timestamp)}` : 'لا أحداث'}
                        </div>
                      </div>
                    </div>
                  );
                };

                return (
                  <div className="space-y-3 no-print" id="pumpsGridSection">
                    {/* SECTION 1: NILE INTAKE RAW WATER PUMPS */}
                    <section className="bg-gradient-to-b from-sky-50/50 via-white to-white border border-sky-200 rounded-xl p-3.5 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-2.5 border-b border-sky-100">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 bg-sky-600 text-white rounded-lg shadow-2xs">
                            <Waves className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h2 className="text-sm font-extrabold text-slate-900">قسم طلمبات عكرة مأخذ النيل</h2>
                              <span className="text-[10px] bg-sky-100 text-sky-800 border border-sky-200 px-1.5 py-0.5 rounded font-bold tabular-nums">{nilePumps.length} طلمبة</span>
                            </div>
                            <p className="text-[11px] text-slate-500">إدارة طلمبات سحب المياه العكرة الخاصة بمأخذ النيل</p>
                          </div>
                        </div>

                        {userPermissions.actions.addDeleteEquipment && (
                          <button
                            onClick={() => handleAddPump('nile_intake')}
                            className="btn bg-sky-700 hover:bg-sky-800 text-white flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-lg cursor-pointer transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" /> إضافة طلمبة مأخذ النيل
                          </button>
                        )}
                      </div>

                      {nilePumps.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
                          {nilePumps.map(p => renderPumpCard(p, true))}
                        </div>
                      ) : (
                        <div className="text-center py-4 bg-slate-50 border border-dashed border-slate-300 rounded-lg">
                          <p className="text-slate-500 text-xs mb-2">لا توجد طلمبات عكرة مضافة في قسم مأخذ النيل حالياً</p>
                          {userPermissions.actions.addDeleteEquipment && (
                            <button
                              onClick={() => handleAddPump('nile_intake')}
                              className="btn bg-white hover:bg-sky-50 text-sky-700 border border-sky-300 text-xs font-bold px-3 py-1.5 min-h-[40px] sm:min-h-0 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Plus className="w-3.5 h-3.5" /> إضافة أول طلمبة مأخذ النيل
                            </button>
                          )}
                        </div>
                      )}
                    </section>

                    {/* SECTION 2: MAIN RAW WATER PUMPS */}
                    <section className="bg-gradient-to-b from-indigo-50/40 via-white to-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-2.5 border-b border-slate-200/70">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 bg-blue-600 text-white rounded-lg shadow-2xs">
                            <Droplet className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h2 className="text-sm font-extrabold text-slate-900">قسم الطلمبات العكرة الرئيسية</h2>
                              <span className="text-[10px] bg-blue-100 text-blue-800 border border-blue-200 px-1.5 py-0.5 rounded font-bold tabular-nums">{mainPumps.length} طلمبة</span>
                            </div>
                            <p className="text-[11px] text-slate-500">متابعة وتشغيل الطلمبات العكرة المباشرة للمحطة</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                          {userPermissions.actions.addDeleteEquipment && (
                            <button
                              onClick={() => handleAddPump('main')}
                              className="btn bg-sky-700 hover:bg-sky-800 text-white flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-lg cursor-pointer transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" /> إضافة طلمبة رئيسية
                            </button>
                          )}
                          {userPermissions.actions.exportAndPrint && (
                            <>
                              <button onClick={handleExportDailySheetCsv} className="btn bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center justify-center gap-1.5 text-xs font-bold px-2.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 flex-1 sm:flex-none rounded-lg cursor-pointer"><Download className="w-3.5 h-3.5" /> مخطط اليوم (CSV)</button>
                              <button onClick={handleExportCsv} className="btn bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 flex items-center justify-center gap-1.5 text-xs font-bold px-2.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 flex-1 sm:flex-none rounded-lg cursor-pointer"><Download className="w-3.5 h-3.5 text-amber-600" /> الأحداث (CSV)</button>
                            </>
                          )}
                        </div>
                      </div>

                      {mainPumps.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
                          {mainPumps.map(p => renderPumpCard(p, false))}
                        </div>
                      ) : (
                        <div className="text-center py-4 bg-slate-50 border border-dashed border-slate-300 rounded-lg">
                          <p className="text-slate-500 text-xs mb-2">لا توجد طلمبات عكرة مضافة في القسم الرئيسي حالياً</p>
                          {userPermissions.actions.addDeleteEquipment && (
                            <button
                              onClick={() => handleAddPump('main')}
                              className="btn bg-white border border-slate-300 text-slate-700 text-xs font-bold px-3 py-1 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <Plus className="w-3.5 h-3.5" /> إضافة طلمبة رئيسية
                            </button>
                          )}
                        </div>
                      )}
                    </section>
                  </div>
                );
              })()}

              <AnalyticsDashboard pumps={pumps} events={events} dailySheet={dailySheet} selectedDate={selectedDate} getPumpActiveMinutesInInterval={getPumpActiveMinutesInInterval} getPumpDisplayValues={getPumpDisplayValues} getRowTotalFlow={getRowTotalFlow} getRowTotalAmps={getRowTotalAmps} />

              {/* 24-Hour Table Grid */}
              <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs" id="hourlySection">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-slate-100 pb-2.5 mb-3 no-print">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-sky-700" />
                      مخطط التشغيل اليومي للطلمبات العكرة (٢٤ ساعة)
                    </h2>
                    <p className="text-slate-500 text-[11px]">جدول التشغيل التفصيلي للأحمال والتدفقات ساعة بساعة</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    {userPermissions.actions.editHourlySheets && (
                      <button onClick={handleAutoFillFromEvents} className="btn bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold px-2.5 py-1.5 sm:py-1 min-h-[40px] sm:min-h-0 rounded-md cursor-pointer">تعبئة الساعات المتوقفة</button>
                    )}
                    {userPermissions.actions.exportAndPrint && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            triggerInstitutionalPrint({
                              isEmbedded,
                              setErrorMessage,
                              sectionTitle: 'الطلمبات العكرة',
                              details: `طباعة تقرير الطلمبات العكرة بتاريخ ${selectedDate}`,
                            })
                          }
                          className="btn bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold px-2.5 py-1.5 sm:py-1 min-h-[40px] sm:min-h-0 rounded-md cursor-pointer inline-flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          طباعة التقرير
                        </button>
                        <button
                          type="button"
                          onClick={handleExportPDF}
                          disabled={isExportingPdf}
                          className={`btn bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold px-2.5 py-1.5 sm:py-1 min-h-[40px] sm:min-h-0 rounded-md cursor-pointer ${isExportingPdf ? 'opacity-50 cursor-wait' : ''}`}
                        >
                          {isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}
                        </button>
                      </>
                    )}
                    <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value || getTodayStr())} className="bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 sm:py-1 min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-md text-xs sm:text-[11px] font-bold outline-none focus:border-sky-600" />
                  </div>
                </div>

                <PrintReportLayout
                  docCode="WOLS-RAW-01"
                  title="تقرير تشغيل الطلمبات العكرة (مأخذ النيل والرئيسية)"
                  subtitle="بيان حالة الوحدات ومعدلات الضخ والأحمال الكهربية على مدار ٢٤ ساعة"
                  stationName={stationName}
                  reportDate={selectedDate}
                  preparedBy={currentUser?.name || operator}
                  logoUrl={logoUrl}
                >
                  {/* Printable Raw Pumps Summary */}
                  <div className="hidden print:block mb-1.5">
                    {(() => {
                      const isNilePump = (p: Pump) => p.category === 'nile_intake' || p.isNileIntake || p.name.includes('مأخذ النيل') || p.name.includes('مأخذ نيل') || p.name.includes('نيل');
                      const nileCount = pumps.filter(isNilePump).length;
                      const mainCount = pumps.length - nileCount;
                      const runningCount = pumps.filter(p => p.status === 'running').length;
                      let totalDailyM3 = 0;
                      if (dailySheet?.rows) {
                        dailySheet.rows.forEach(r => {
                          const rowFlowLs = parseFloat(getRowTotalFlow(r)) || 0;
                          totalDailyM3 += rowFlowLs * 3.6;
                        });
                      }
                      return (
                        <div className="space-y-1.5 mb-1.5">
                          <div className="border-2 border-sky-950 border-t-[3px] border-t-sky-700 divide-x divide-x-reverse divide-slate-500 grid grid-cols-4 print-grid-cols-4 text-center tabular-nums bg-white">
                            <div className="p-1.5">
                              <span className="text-[10px] text-sky-950 font-black block">إجمالي الطلمبات العكرة</span>
                              <span className="text-[13px] font-black text-sky-900">{pumps.length} ({nileCount} مأخذ / {mainCount} رئيسية)</span>
                            </div>
                            <div className="p-1.5">
                              <span className="text-[10px] text-sky-950 font-black block">حالة التشغيل الآن</span>
                              <span className="text-[13px] font-black text-emerald-800">{runningCount} عاملة · <span className="text-slate-700">{pumps.length - runningCount} متوقفة</span></span>
                            </div>
                            <div className="p-1.5">
                              <span className="text-[10px] text-sky-950 font-black block">إجمالي السحب اليومي المقدر</span>
                              <span className="text-[13px] font-black text-indigo-800">{Math.round(totalDailyM3).toLocaleString()} م³</span>
                            </div>
                            <div className="p-1.5">
                              <span className="text-[10px] text-sky-950 font-black block">أحداث التشغيل المسجلة باليوم</span>
                              <span className="text-[13px] font-black text-amber-800">{events.filter(e => isTimestampOnSelectedDate(e.timestamp, selectedDate)).length} حدث</span>
                            </div>
                          </div>
                          <div>
                            <h3 className="text-[12px] font-black text-sky-950 border-b-2 border-sky-800 pb-0.5 mb-1 text-right">
                              أولاً: بيان كفاءة ومواصفات طلمبات المأخذ العكر ({pumps.length} وحدة)
                            </h3>
                            <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                              <thead className="font-black">
                                <tr>
                                  <th className="p-1.5 border border-slate-400 text-right">الطلمبة</th>
                                  <th className="p-1.5 border border-slate-400">القسم</th>
                                  <th className="p-1.5 border border-slate-400">الحالة</th>
                                  <th className="p-1.5 border border-slate-400">التصرف (ل/ث)</th>
                                  <th className="p-1.5 border border-slate-400">الضغط (بار)</th>
                                  <th className="p-1.5 border border-slate-400">الأمبير (أ)</th>
                                  <th className="p-1.5 border border-slate-400">العداد التراكمي (ساعة)</th>
                                </tr>
                              </thead>
                              <tbody>
                                {pumps.map(p => (
                                  <tr key={p.id}>
                                    <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{p.name}</td>
                                    <td className="p-1.5 border border-slate-400 font-bold text-sky-900">{isNilePump(p) ? 'مأخذ النيل' : 'رئيسية'}</td>
                                    <td className={`p-1.5 border border-slate-400 font-black ${p.status === 'running' ? 'text-emerald-800' : 'text-slate-600'}`}>{p.status === 'running' ? 'تعمل' : 'متوقفة'}</td>
                                    <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-900">{p.discharge ?? '—'}</td>
                                    <td className="p-1.5 border border-slate-400 font-mono font-bold text-indigo-800">{p.pressure ?? '—'}</td>
                                    <td className="p-1.5 border border-slate-400 font-mono font-bold text-amber-800">{p.amperage ?? '—'}</td>
                                    <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-slate-900">{(getPumpLiveSeconds(p) / 3600).toFixed(1)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <h3 className="text-[12px] font-black text-sky-950 border-b-2 border-sky-800 pb-0.5 pt-0.5 text-right">
                            ثانياً: سجل القراءات والأحمال الكهربية الساعي (٢٤ ساعة)
                          </h3>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="overflow-x-auto rounded-lg border-2 border-sky-900/75 shadow-xs print:hidden no-pdf" dir="rtl">
                    <table className="w-full text-xs text-center border-collapse tabular-nums">
                      <thead className="bg-sky-100/80 text-sky-950 border-b-2 border-sky-800 select-none">
                        <tr className="border-b border-slate-400/80">
                          <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[72px] sticky right-0 bg-sky-100 z-20">
                            الساعة
                          </th>
                          <th rowSpan={3} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[100px]">
                            التصرف الكلي (ل/ث)
                          </th>
                          <th colSpan={4} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs">
                            اللوحة الكهربية
                          </th>
                          {pumps.map((pump) => (
                            <th key={pump.id} colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-black text-xs min-w-[130px]">
                              <div className="font-black text-sky-950">{pump.name}</div>
                              <div className="flex flex-wrap justify-center items-center gap-x-1 text-[10.5px] text-sky-800 font-bold mt-0.5">
                                {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                                {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                                {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                              </div>
                            </th>
                          ))}
                          {pumps.length === 0 && (
                            <th colSpan={2} className="p-1.5 border-l border-slate-400/80 text-center align-middle font-bold text-xs min-w-[130px] italic text-red-700">
                              لا توجد طلمبات عكرة مضافة بعد
                            </th>
                          )}
                          <th rowSpan={3} className="p-1.5 text-center align-middle font-black text-xs min-w-[180px]">
                            ملاحظات التشغيل
                          </th>
                        </tr>
                        <tr className="border-b border-slate-400/80">
                          <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[60px]">فولت (V)</th>
                          <th colSpan={3} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px]">الأمبير</th>
                          {pumps.map((pump) => (
                            <Fragment key={pump.id}>
                              <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">تصرف</th>
                              <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-extrabold text-[11px] min-w-[65px]">أمبير</th>
                            </Fragment>
                          ))}
                          {pumps.length === 0 && (
                            <>
                              <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-bold text-[11px] min-w-[65px] opacity-60">-</th>
                              <th rowSpan={2} className="p-1 border-l border-slate-400/80 text-center align-middle font-bold text-[11px] min-w-[65px] opacity-60">-</th>
                            </>
                          )}
                        </tr>
                        <tr>
                          <th className="p-0.5 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[45px]">وجه ١</th>
                          <th className="p-0.5 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[45px]">وجه ٢</th>
                          <th className="p-0.5 border-l border-slate-400/80 text-center align-middle font-extrabold text-[10px] min-w-[45px]">وجه ٣</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300 bg-white">
                        {dailySheet?.rows.map((row, rowIndex) => {
                          return (
                            <tr key={rowIndex} className="hover:bg-sky-50/40 transition-colors h-8">
                              <td className="p-1 border-l border-slate-300 text-center font-extrabold text-sky-950 bg-slate-100/80 text-[11.5px] select-none sticky right-0 z-10">
                                {row.hourLabel}
                              </td>
                              <td className="p-0 border-l border-slate-300 h-8 text-center bg-sky-50/50 text-sky-900 font-extrabold text-[11.5px]">
                                <div className="w-full h-full flex items-center justify-center">{getRowTotalFlow(row)}</div>
                              </td>
                              <td className="p-0 border-l border-slate-300 h-8">
                                <EditableCell readOnly={!userPermissions.actions.editHourlySheets} value={row.voltage} onChange={(val) => handleCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                              </td>
                              <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 text-amber-800 font-extrabold text-[11.5px]">
                                <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                              </td>
                              <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 text-amber-800 font-extrabold text-[11.5px]">
                                <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                              </td>
                              <td className="p-0 border-l border-slate-300 h-8 text-center bg-amber-50/40 text-amber-800 font-extrabold text-[11.5px]">
                                <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                              </td>
                              {pumps.map((pump) => {
                                const { flow, amps, activeMins, wasRunning } = getPumpDisplayValues(row, pump);
                                const cellBg = wasRunning ? 'bg-sky-50/70' : '';
                                const cellTitle = wasRunning
                                  ? `الطلمبة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                                  : `الطلمبة كانت متوقفة خلال هذه الساعة`;
                                return (
                                  <Fragment key={pump.id}>
                                    <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg}`} title={cellTitle}>
                                      <EditableCell readOnly={!userPermissions.actions.editHourlySheets} value={flow} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                                    </td>
                                    <td className={`p-0 border-l border-slate-300 h-8 relative ${cellBg}`} title={cellTitle}>
                                      <EditableCell readOnly={!userPermissions.actions.editHourlySheets} value={amps} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                                    </td>
                                  </Fragment>
                                );
                              })}
                              {pumps.length === 0 && (
                                <>
                                  <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                                  <td className="p-0 border-l border-slate-300 h-8 bg-slate-50 text-slate-600 text-center font-bold">-</td>
                                </>
                              )}
                              <td className="p-0 h-8">
                                <EditableCell readOnly={!userPermissions.actions.editHourlySheets} value={row.notes} onChange={(val) => handleCellChange(rowIndex, 'notes', val)} placeholder="أضف ملاحظات..." className="text-right px-2" />
                              </td>
                            </tr>
                          );
                        })}
                        {(!dailySheet || dailySheet.rows.length === 0) && (
                          <tr>
                            <td colSpan={7 + (pumps.length > 0 ? pumps.length * 2 : 2)} className="py-6 text-center text-slate-600 font-bold text-xs">جاري تحميل مخطط التشغيل اليومي...</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Print & PDF Auto-Split Hourly Tables (Max 5 pumps per block, preserving Fixed + Electrical Panel columns on every continuation table) */}
                  <div className="hidden print:block space-y-2" dir="rtl">
                    {(() => {
                      const CHUNK_SIZE = 5;
                      const pumpChunks: Pump[][] = pumps.length === 0
                        ? [[]]
                        : Array.from({ length: Math.ceil(pumps.length / CHUNK_SIZE) }, (_, i) =>
                            pumps.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
                          );

                      return pumpChunks.map((pumpChunk, chunkIdx) => {
                        const isLastChunk = chunkIdx === pumpChunks.length - 1;
                        return (
                          <div key={`raw-print-chunk-${chunkIdx}`}>
                            {pumpChunks.length > 1 && (
                              <div className="flex items-center justify-between border-b-2 border-sky-800 pb-0.5 mb-1 text-[10px] font-black text-sky-950">
                                <span>
                                  تابع سجل القراءات الساعي — الجزء ({chunkIdx + 1} من {pumpChunks.length}): {pumpChunk.map((p) => p.name).join('، ')}
                                  {isLastChunk ? ' وملاحظات التشغيل' : ''}
                                </span>
                                <span className="text-[9.5px] font-bold text-slate-700">
                                  الأعمدة الثابتة واللوحة الكهربية متكررة لسهولة المطابقة
                                </span>
                              </div>
                            )}
                            <table className="w-full text-[10px] text-center border-collapse tabular-nums">
                              <thead>
                                <tr>
                                  <th rowSpan={3} className="text-center align-middle font-black text-sky-950">الساعة</th>
                                  <th rowSpan={3} className="text-center align-middle font-black text-sky-950">التصرف الكلي (ل/ث)</th>
                                  <th colSpan={4} className="text-center align-middle font-black text-sky-950">اللوحة الكهربية</th>
                                  {pumpChunk.map((pump) => (
                                    <th key={pump.id} colSpan={2} className="text-center align-middle font-black">
                                      <div className="font-black text-sky-950">{pump.name}</div>
                                      <div className="flex flex-wrap justify-center items-center gap-x-1 text-[9px] text-sky-800 font-extrabold">
                                        {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} ل/ث)</span>}
                                        {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                                        {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                                      </div>
                                    </th>
                                  ))}
                                  {pumpChunk.length === 0 && (
                                    <th colSpan={2} className="text-center align-middle font-bold italic text-red-700">
                                      لا توجد طلمبات عكرة مضافة بعد
                                    </th>
                                  )}
                                  {isLastChunk && (
                                    <th rowSpan={3} className="text-center align-middle font-black text-sky-950">ملاحظات التشغيل</th>
                                  )}
                                </tr>
                                <tr>
                                  <th rowSpan={2} className="text-center align-middle font-extrabold">فولت (V)</th>
                                  <th colSpan={3} className="text-center align-middle font-extrabold">الأمبير</th>
                                  {pumpChunk.map((pump) => (
                                    <Fragment key={pump.id}>
                                      <th rowSpan={2} className="text-center align-middle font-extrabold">تصرف (ل/ث)</th>
                                      <th rowSpan={2} className="text-center align-middle font-extrabold">أمبير (A)</th>
                                    </Fragment>
                                  ))}
                                  {pumpChunk.length === 0 && (
                                    <>
                                      <th rowSpan={2} className="text-center align-middle opacity-60">-</th>
                                      <th rowSpan={2} className="text-center align-middle opacity-60">-</th>
                                    </>
                                  )}
                                </tr>
                                <tr>
                                  <th className="text-center align-middle font-extrabold">وجه ١</th>
                                  <th className="text-center align-middle font-extrabold">وجه ٢</th>
                                  <th className="text-center align-middle font-extrabold">وجه ٣</th>
                                </tr>
                              </thead>
                              <tbody>
                                {dailySheet?.rows.map((row, rowIndex) => (
                                  <tr key={rowIndex}>
                                    <td className="font-black text-sky-950 whitespace-nowrap">{row.hourLabel}</td>
                                    <td className="font-mono font-black text-sky-900">{getRowTotalFlow(row)}</td>
                                    <td className="font-mono font-bold text-slate-900">{row.voltage || '-'}</td>
                                    <td className="font-mono font-bold text-amber-800">{getRowTotalAmps(row)}</td>
                                    <td className="font-mono font-bold text-amber-800">{getRowTotalAmps(row)}</td>
                                    <td className="font-mono font-bold text-amber-800">{getRowTotalAmps(row)}</td>
                                    {pumpChunk.map((pump) => {
                                      const { flow, amps, wasRunning } = getPumpDisplayValues(row, pump);
                                      return (
                                        <Fragment key={pump.id}>
                                          <td className={`font-mono ${wasRunning ? 'font-black text-sky-900' : 'font-semibold text-slate-600'}`}>
                                            {flow || '-'}
                                          </td>
                                          <td className={`font-mono ${wasRunning ? 'font-black text-amber-800' : 'font-semibold text-slate-600'}`}>
                                            {amps || '-'}
                                          </td>
                                        </Fragment>
                                      );
                                    })}
                                    {pumpChunk.length === 0 && (
                                      <>
                                        <td className="text-slate-600">-</td>
                                        <td className="text-slate-600">-</td>
                                      </>
                                    )}
                                    {isLastChunk && (
                                      <td className="text-right font-semibold text-slate-900 whitespace-normal break-words min-w-[110px]">
                                        {row.notes || '-'}
                                      </td>
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      });
                    })()}
                  </div>

                  {/* Printable Day Events & Signatures */}
                  <div className="hidden print:block mt-2 text-right">
                    <h3 className="text-[12px] font-black text-sky-950 border-b-2 border-sky-800 pb-0.5 mb-1">
                      ثالثاً: ملخص أحداث التشغيل والإيقاف بتاريخ {selectedDate}
                    </h3>
                    <table className="w-full text-[10.5px] text-center border-collapse border-2 border-sky-950 bg-white">
                      <thead className="font-black">
                        <tr>
                          <th className="p-1.5 border border-slate-400 text-right">الطلمبة</th>
                          <th className="p-1.5 border border-slate-400">الحدث</th>
                          <th className="p-1.5 border border-slate-400">التشغيل</th>
                          <th className="p-1.5 border border-slate-400">الإيقاف</th>
                          <th className="p-1.5 border border-slate-400">المدة</th>
                          <th className="p-1.5 border border-slate-400 text-right">ملاحظات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {events.filter(e => isTimestampOnSelectedDate(e.timestamp, selectedDate)).slice(0, 30).map(ev => {
                          const d = getEventDetails(ev);
                          return (
                            <tr key={ev.id}>
                              <td className="p-1.5 border border-slate-400 text-right font-extrabold text-slate-950">{ev.pumpName}</td>
                              <td className={`p-1.5 border border-slate-400 font-extrabold ${ev.type === 'start' ? 'text-emerald-800' : 'text-rose-800'}`}>{ev.type === 'start' ? 'تشغيل' : ev.type === 'stop' ? 'إيقاف' : ev.type}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.startTime}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-bold text-slate-900">{d.stopTime}</td>
                              <td className="p-1.5 border border-slate-400 font-mono font-extrabold text-sky-900">{d.duration}</td>
                              <td className="p-1.5 border border-slate-400 text-right font-semibold text-slate-800">{ev.note || '—'}</td>
                            </tr>
                          );
                        })}
                        {events.filter(e => isTimestampOnSelectedDate(e.timestamp, selectedDate)).length === 0 && (
                          <tr><td colSpan={6} className="p-2 font-bold text-slate-700">لا توجد أحداث تشغيل/إيقاف مسجلة في هذا التاريخ</td></tr>
                        )}
                      </tbody>
                    </table>
                    <PrintReportSignatures preparedBy={currentUser?.name || operator} />
                  </div>
                </PrintReportLayout>
              </section>

              {/* Events Log List */}
              <section className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs no-print" id="eventLogSection">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 mb-3">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5"><Activity className="w-4 h-4 text-sky-700" /> سجل الأحداث والعمليات</h2>
                  <div className="flex flex-wrap gap-2 items-center w-full sm:w-auto">
                    <select value={filterPumpId} onChange={(e) => setFilterPumpId(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 sm:py-1 min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-md text-sm sm:text-xs font-bold outline-none"><option value="all">كل الطلمبات العكرة</option>{pumps.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}</select>
                    <input type="text" placeholder="البحث في الملاحظات أو المديرين..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-1.5 sm:py-1 min-h-[40px] sm:min-h-0 rounded-md text-sm sm:text-xs outline-none w-full sm:w-52" />
                  </div>
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs text-right border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600"><th className="py-2 px-3 font-bold">الطلمبة العكرة</th><th className="py-2 px-3 font-bold text-center">الحدث</th><th className="py-2 px-3 font-bold">ساعة التشغيل</th><th className="py-2 px-3 font-bold">ساعة التوقف</th><th className="py-2 px-3 font-bold">إجمالي ساعات التشغيل</th><th className="py-2 px-3 font-bold">مدير المحطة</th><th className="py-2 px-3 font-bold">ملاحظات فنية</th><th className="py-2 px-3 w-10"></th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredEvents.map((e) => {
                        const details = getEventDetails(e);
                        return (
                          <tr key={e.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-bold text-slate-900">{e.pumpName}</td>
                            <td className="py-2 px-3 text-center"><span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded ${e.type === 'start' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{e.type === 'start' ? 'تشغيل' : 'إيقاف'}</span></td>
                            <td className="py-2 px-3 text-slate-700 font-semibold">{details.startTime}</td>
                            <td className="py-2 px-3 text-slate-700 font-semibold">{details.stopTime}</td>
                            <td className="py-2 px-3 text-sky-700 font-bold font-mono">{details.duration}</td>
                            <td className="py-2 px-3 text-slate-700">{e.operator || '—'}</td>
                            <td className="py-2 px-3 text-slate-500">{e.note || '—'}</td>
                            <td className="py-2 px-3 text-left">
                              {userPermissions.actions.deleteLogs && (
                                <button onClick={() => handleDeleteEvent(e.id)} className="text-slate-400 hover:text-red-600 cursor-pointer">✕</button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

      {activeTab === 'report' && userPermissions.tabs.report && (
        <DailyReportTab dailySheet={dailySheet} selectedDate={selectedDate} setSelectedDate={setSelectedDate} stationName={stationName} operator={operator} pumps={pumps} events={events} isEmbedded={isEmbedded} setErrorMessage={setErrorMessage} getPumpActiveMinutesInInterval={getPumpActiveMinutesInInterval} getPumpDisplayValues={getPumpDisplayValues} getRowTotalFlow={getRowTotalFlow} getRowTotalAmps={getRowTotalAmps} logoUrl={logoUrl} formatMinutesToArabic={formatMinutesToArabic} isTimestampOnSelectedDate={isTimestampOnSelectedDate} getEventDetails={getEventDetails} setActiveTab={setActiveTab} selectedStationId={selectedStationId} permissions={userPermissions} />
      )}

      {activeTab === 'shifts' && userPermissions.tabs.shifts && (
        <ShiftsTab stationName={stationName} setErrorMessage={setErrorMessage} selectedMonth={selectedMonth} setSelectedMonth={setSelectedMonth} handleExportShiftsPDF={handleExportShiftsPDF} isExportingPdf={isExportingPdf} selectedStationId={selectedStationId} permissions={userPermissions} logoUrl={logoUrl} operator={currentUser?.name || operator} isEmbedded={isEmbedded} />
      )}

      {activeTab === 'wash' && userPermissions.tabs.wash && (
        <WashPumpsTab operator={operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} permissions={userPermissions} logoUrl={logoUrl} isEmbedded={isEmbedded} />
      )}

      {activeTab === 'filtered' && userPermissions.tabs.filtered && (
        <FilteredPumpsTab operator={operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} selectedDate={selectedDate} setSelectedDate={setSelectedDate} permissions={userPermissions} logoUrl={logoUrl} isEmbedded={isEmbedded} />
      )}

      {activeTab === 'booster' && userPermissions.tabs.booster && (
        <BoosterChlorinePumpsTab operator={operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} permissions={userPermissions} logoUrl={logoUrl} isEmbedded={isEmbedded} />
      )}

      {activeTab === 'alum' && userPermissions.tabs.alum && (
        <AlumHouseTab operator={currentUser?.name || operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} permissions={userPermissions} logoUrl={logoUrl} isEmbedded={isEmbedded} />
      )}

      {activeTab === 'treatment' && userPermissions.tabs.treatment && (
        <TreatmentUnitsTab stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} permissions={userPermissions} logoUrl={logoUrl} isEmbedded={isEmbedded} operator={currentUser?.name || operator} />
      )}

      {activeTab === 'users' && userPermissions.tabs.users && (
        <UsersTab 
          selectedStationId={selectedStationId} 
          users={users} 
          currentUser={currentUser} 
          setErrorMessage={setErrorMessage} 
          stations={stations}
          stationName={stationName}
          permissions={userPermissions}
          logoUrl={logoUrl}
          isEmbedded={isEmbedded}
          onOpenPermissions={userPermissions.tabs.permissions ? (userId) => {
            setSelectedPermissionUserId(userId);
            setActiveTab('permissions');
          } : undefined}
        />
      )}

      {activeTab === 'permissions' && userPermissions.tabs.permissions && (
        <PermissionsTab
          users={users}
          stations={stations}
          selectedStationId={selectedStationId}
          stationName={stationName}
          permissions={userPermissions}
          logoUrl={logoUrl}
          isEmbedded={isEmbedded}
          currentUser={currentUser}
          onUpdateCurrentUserPermissions={(userId, nextPerms) => {
            if (currentUser && currentUser.id === userId) {
              setCurrentUser(prev => prev ? { ...prev, permissions: nextPerms } : null);
            }
          }}
          setErrorMessage={setErrorMessage}
          initialSelectedUserId={selectedPermissionUserId}
        />
      )}

      {activeTab === 'logs' && userPermissions.tabs.logs && (
        <LogsTab 
          selectedStationId={selectedStationId} 
          stationName={stationName}
          currentUser={currentUser} 
          setErrorMessage={setErrorMessage}
          permissions={userPermissions}
          logoUrl={logoUrl}
          isEmbedded={isEmbedded}
        />
      )}

      {activeTab === 'admin_report' && userPermissions.tabs.admin_report && (
        <AdminReportTab 
          stations={stations}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          currentUser={currentUser}
          setErrorMessage={setErrorMessage}
          permissions={userPermissions}
          logoUrl={logoUrl}
          isEmbedded={isEmbedded}
        />
      )}

      {activeTab === 'backup' && userPermissions.tabs.backup && (
        <BackupRestoreTab 
          selectedStationId={selectedStationId} 
          stationName={stationName}
          stations={stations} 
          currentUser={currentUser}
          permissions={userPermissions}
          setErrorMessage={setErrorMessage}
          logoUrl={logoUrl}
          isEmbedded={isEmbedded}
        />
      )}

          {/* Footer */}
          <footer id="mainFooter" className="w-full text-center text-[10px] text-slate-500 mt-4 pt-3 border-t border-slate-200 leading-relaxed no-print" dir="rtl">
            <span>© ٢٠٢٦ الشركة القابضة لمياه الشرب والصرف الصحي - قطاع تكنولوجيا المعلومات</span>
            <span className="mx-2 text-slate-300">·</span>
            <span className="font-bold text-sky-700">برمجة وتطوير مهندس هاني البسيوني</span>
          </footer>
        </main>
      </div>

      {/* Mobile Fixed Thumb-Zone Bottom Navigation Bar (Visible on <lg) */}
      <nav
        aria-label="التنقل السريع للموبايل"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-35 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe shadow-[0_-4px_16px_rgba(15,23,42,0.06)] no-print"
      >
        <div
          className="grid h-[58px] max-w-md mx-auto"
          style={{ gridTemplateColumns: `repeat(${mobileBottomNavItems.length + 1}, minmax(0, 1fr))` }}
        >
          {mobileBottomNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setIsMobileSidebarOpen(false);
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 px-1 min-h-[44px] text-[10px] font-bold transition-colors cursor-pointer ${
                  isActive
                    ? 'text-sky-700 bg-sky-50/75'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {isActive && (
                  <span className="absolute top-0 left-3 right-3 h-[2.5px] rounded-b bg-sky-600" aria-hidden="true" />
                )}
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate max-w-full leading-tight">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(true)}
            className={`relative flex flex-col items-center justify-center gap-0.5 px-1 min-h-[44px] text-[10px] font-bold transition-colors cursor-pointer ${
              isMobileSidebarOpen
                ? 'text-sky-700 bg-sky-50/75'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Menu className="w-[18px] h-[18px] shrink-0" />
            <span className="truncate max-w-full leading-tight">الأقسام</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      {stopPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" id="stopPumpModal">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-xl">
            <h3 className="text-sm font-extrabold text-slate-900 mb-2">إيقاف تشغيل "{stopPumpModal.name}"</h3>
            <textarea placeholder="ملاحظات فنية (اختياري)..." value={stopNote} onChange={(e) => setStopNote(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-3 py-2 rounded-lg text-sm sm:text-xs outline-none min-h-[80px] focus:border-sky-600" />
            <div className="flex justify-end gap-2 mt-3">
              <button onClick={() => setStopPumpModal(null)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmStopPump} className="btn bg-red-600 hover:bg-red-700 text-white px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">تأكيد الإيقاف</button>
            </div>
          </div>
        </div>
      )}

      {deletePumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-xl">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف طلمبة عكرة</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{deletePumpModal.name}"؟</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeletePumpModal(null)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeletePump} className="btn bg-red-600 hover:bg-red-700 text-white px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {deleteEventModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-xl">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف حدث من السجل</h3>
            <p className="text-slate-600 text-xs mb-4">هل تريد حذف هذا الحدث من السجل نهائياً؟</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteEventModal(null)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeleteEvent} className="btn bg-red-600 hover:bg-red-700 text-white px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {showPdfModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">تصدير الجدول كـ PDF</h3>
            <p className="text-slate-600 text-xs mb-4">تمنع المتصفحات الطباعة من داخل إطارات المعاينة المدمجة. يرجى تفعيل علامة تبويب جديدة أو حفظ كـ PDF.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowPdfModal(false)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={() => { setShowPdfModal(false); window.print(); }} className="btn bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">طباعة وتصدير</button>
            </div>
          </div>
        </div>
      )}

      {showAddPumpModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-xl">
            <h3 className="text-sm font-extrabold text-slate-900 mb-3">إضافة طلمبة عكرة جديدة للمحطة</h3>
            <div className="space-y-3 mb-4 text-xs">
              <div>
                <label className="block text-slate-700 mb-1 font-bold">تحديد قسم الطلمبة العكرة:</label>
                <select
                  value={newPumpCategory}
                  onChange={(e) => {
                    const cat = e.target.value as 'main' | 'nile_intake';
                    setNewPumpCategory(cat);
                    if (cat === 'nile_intake' && (!newPumpName || newPumpName.startsWith('طلمبة عكرة'))) {
                      const count = pumps.filter(p => p.category === 'nile_intake' || p.isNileIntake || p.name.includes('مأخذ النيل')).length + 1;
                      setNewPumpName(`طلمبة عكرة مأخذ النيل ${count}`);
                    } else if (cat === 'main' && (!newPumpName || newPumpName.includes('مأخذ النيل'))) {
                      const count = pumps.filter(p => p.category !== 'nile_intake' && !p.isNileIntake && !p.name.includes('مأخذ النيل')).length + 1;
                      setNewPumpName(`طلمبة عكرة ${count}`);
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none font-bold"
                >
                  <option value="main">القسم الرئيسي (طلمبة عكرة عادية / رئيسية)</option>
                  <option value="nile_intake">قسم مأخذ النيل (طلمبة عكرة مأخذ النيل)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-700 mb-1 font-bold">اسم الطلمبة العكرة:</label>
                <input type="text" placeholder="مثال: طلمبة عكرة ٣" value={newPumpName} onChange={(e) => setNewPumpName(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-700 mb-1 font-bold text-[11px]">التصرف (ل/ث):</label>
                  <input type="number" step="any" placeholder="٢٥" value={newPumpDischarge} onChange={(e) => setNewPumpDischarge(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none text-left" dir="ltr" />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1 font-bold text-[11px]">الضغط (بار):</label>
                  <input type="number" step="any" placeholder="٤" value={newPumpPressure} onChange={(e) => setNewPumpPressure(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none text-left" dir="ltr" />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1 font-bold text-[11px]">الأمبير (A):</label>
                  <input type="number" step="any" placeholder="٥٠" value={newPumpAmperage} onChange={(e) => setNewPumpAmperage(e.target.value)} className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none text-left" dir="ltr" />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowAddPumpModal(false)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmAddPump} className="btn bg-sky-700 hover:bg-sky-800 text-white px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">تأكيد الإضافة</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Station Modal */}
      {showAddStationModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-xl">
            <h3 className="text-sm font-extrabold text-slate-900 mb-2">إضافة محطة جديدة</h3>
            <div className="space-y-3 mb-4 text-xs">
              <div>
                <label className="block text-slate-700 mb-1 font-bold">اسم المحطة الجديدة:</label>
                <input
                  type="text"
                  placeholder="مثال: محطة مياه أكتوبر"
                  value={newStationName}
                  onChange={(e) => setNewStationName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowAddStationModal(false)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={handleAddStation} className="btn bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">تأكيد الإضافة</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Station Confirmation Modal */}
      {showDeleteStationModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-xl">
            <h3 className="text-sm font-extrabold text-slate-900 mb-1.5">حذف المحطة</h3>
            <p className="text-slate-600 text-xs mb-4">هل أنت متأكد من رغبتك في حذف محطة "{showDeleteStationModal.name}" بالكامل؟ سيؤدي ذلك إلى حذف كافة بيانات التشغيل الخاصة بها.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowDeleteStationModal(null)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={() => handleDeleteStation(showDeleteStationModal)} className="btn bg-red-600 hover:bg-red-700 text-white px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Station Modal */}
      {showEditStationModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-xl">
            <div className="flex items-center gap-2 mb-3">
              <Edit3 className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-extrabold text-slate-900">تعديل بيانات المحطة</h3>
            </div>
            <div className="space-y-3 mb-4 text-xs">
              <div>
                <label className="block text-slate-700 mb-1 font-bold">اسم المحطة:</label>
                <input
                  type="text"
                  placeholder="أدخل اسم المحطة الجديد..."
                  value={editStationName}
                  onChange={(e) => setEditStationName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-slate-700 mb-1 font-bold">اسم مدير المحطة:</label>
                <input
                  type="text"
                  placeholder="أدخل اسم المدير..."
                  value={editStationOperator}
                  onChange={(e) => setEditStationOperator(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 text-slate-900 px-2.5 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-sm sm:text-xs outline-none focus:border-emerald-600"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowEditStationModal(null)} className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={handleSaveStationEdit} className="btn bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                حفظ التعديلات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Emergency Station Shutdown Modal */}
      {showShutdownModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center z-50 p-3 sm:p-4" dir="rtl">
          <div className="bg-white border border-red-200 rounded-xl p-4 sm:p-5 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl">
            <div className="flex items-center gap-2 text-red-700 mb-3">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-sm font-extrabold text-slate-900">تأكيد إيقاف المحطة بالكامل تلقائياً</h3>
            </div>

            <p className="text-slate-600 text-xs mb-3 leading-relaxed">
              تنبيه: سيؤدي هذا الإجراء إلى إيقاف تشغيل <strong>جميع المعدات قيد العمل حالياً بالمحطة دفعة واحدة</strong>، بما في ذلك الطلمبات العكرة، طلمبات المرشحة، طلمبات الغسيل والبلاورات، طلمبات البوستر، وأجهزة حقن الكلور.
            </p>

            <div className="mb-4">
              <label className="block text-xs font-bold text-slate-800 mb-1.5">يرجى تحديد سبب الإيقاف الكامل للمحطة:</label>
              <div className="space-y-1.5">
                {[
                  { id: 'power_outage', label: 'انقطاع التيار الكهربائي' },
                  { id: 'canal_cleaning', label: 'التطهير في الترعة (المجرى المائي)' },
                  { id: 'network_maintenance', label: 'صيانة بالشبكات الخارجية' },
                  { id: 'internal_maintenance', label: 'صيانة داخلية بالمحطة' }
                ].map((reason) => (
                  <label
                    key={reason.id}
                    className={`flex items-center gap-2.5 p-2.5 min-h-[44px] sm:min-h-0 rounded-lg border transition-colors cursor-pointer ${
                      shutdownReason === reason.id
                        ? 'bg-red-50 border-red-300 text-red-900 font-bold'
                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="shutdown_reason"
                      value={reason.id}
                      checked={shutdownReason === reason.id}
                      onChange={() => setShutdownReason(reason.id)}
                      className="accent-red-600 cursor-pointer w-4 h-4 sm:w-3.5 sm:h-3.5"
                    />
                    <span className="text-xs">{reason.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowShutdownModal(false)}
                className="btn bg-slate-100 border border-slate-300 text-slate-700 px-3 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء وتراجع
              </button>
              <button
                type="button"
                disabled={!shutdownReason}
                onClick={() => handleShutdownEntireStation(shutdownReason)}
                className={`btn px-4 py-2 sm:py-1.5 min-h-[42px] sm:min-h-0 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  shutdownReason
                    ? 'bg-red-600 hover:bg-red-700 text-white cursor-pointer'
                    : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                تأكيد الإيقاف الشامل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shutdown Action Loading overlay */}
      {shutdownLoading && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-[1px] flex flex-col items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-xs w-full text-center shadow-xl">
            <div className="relative mb-4 mx-auto w-12 h-12">
              <div className="w-12 h-12 rounded-full border-4 border-red-100 border-t-red-600 animate-spin"></div>
              <div className="absolute inset-0 flex items-center justify-center">
                <Power className="w-5 h-5 text-red-600" />
              </div>
            </div>
            <h3 className="text-xs font-extrabold text-slate-900 leading-relaxed">{shutdownLoadingText}</h3>
            <p className="text-[10px] text-slate-500 mt-1.5">يرجى الانتظار، يتم الآن مزامنة وتحديث حالة جميع معدات المحطة...</p>
          </div>
        </div>
      )}
    </div>
  );
}
