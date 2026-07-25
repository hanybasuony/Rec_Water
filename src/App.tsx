/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, Fragment } from 'react';
import html2pdf from 'html2pdf.js';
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
  Waves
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
import { Pump, PumpEvent, HourlyLog, DailySheet, DailySheetRow, Station, AppUser } from './types';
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
import { LogsTab } from './components/LogsTab';
import { AdminReportTab } from './components/AdminReportTab';
import { BackupRestoreTab } from './components/BackupRestoreTab';
import { LoginScreen } from './components/LoginScreen';
import { processBackwashAutomationForStation } from './lib/backwashAutomation';
import { processDailyPumpRotation, rotatePumpsForType } from './lib/pumpRotation';
import { isMahallaAbuAliStation, isExcludedFromPumpRotation } from './lib/stationUtils';

const logoUrl = new URL('./assets/images/hcww_logo_icon_1783489841266.jpg', import.meta.url).href;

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
  const [hourly, setHourly] = useState<HourlyLog>({});
  const [dailySheet, setDailySheet] = useState<DailySheet | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr());
  
  // UI states
  const [activeTab, setActiveTab] = useState<'report' | 'shifts' | 'control' | 'filtered' | 'wash' | 'booster' | 'alum' | 'treatment' | 'users' | 'logs' | 'admin_report' | 'backup'>('report');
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

  useEffect(() => {
    const timer = setInterval(() => {
      setTick(t => t + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Real-time listener for all Stations
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'stations'), (snapshot) => {
      const list: Station[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Station);
      });
      setStations(list);

      // If no stations exist, seed the default main-station
      if (snapshot.empty) {
        const defaultId = 'main-station';
        setDoc(doc(db, 'stations', defaultId), {
          id: defaultId,
          name: 'المحطة الرئيسية',
          operator: 'مشغل افتراضي',
          createdAt: Date.now()
        });
        localStorage.setItem('selectedStationId', defaultId);
        setSelectedStationId(defaultId);
      }
    }, (error) => {
      console.error("Stations listener error:", error);
      setErrorMessage(`خطأ في جلب قائمة المحطات: ${error.message}`);
    });
    return () => unsubscribe();
  }, []);

  // Continuous background timer for Filter Backwash Automation & 24h Daily Pump Rotation
  useEffect(() => {
    if (!selectedStationId) return;
    const interval = setInterval(() => {
      processBackwashAutomationForStation(selectedStationId);
      processDailyPumpRotation(selectedStationId);
    }, 2000);
    return () => clearInterval(interval);
  }, [selectedStationId]);

  // One-time automatic migration logic from legacy root collections to subcollections under main-station
  useEffect(() => {
    if (selectedStationId !== 'main-station') return;

    const runMigration = async () => {
      try {
        const migrationDone = localStorage.getItem('migration_v2_done');
        if (migrationDone) return;

        console.log("Running migration to multi-station structure...");
        
        const copyCollection = async (oldCollPath: string, newCollPath: string) => {
          const oldSnap = await getDocs(collection(db, oldCollPath));
          if (!oldSnap.empty) {
            for (const docSnap of oldSnap.docs) {
              const data = docSnap.data();
              await setDoc(doc(db, newCollPath, docSnap.id), data);
            }
          }
        };

        await copyCollection('pumps', `stations/main-station/pumps`);
        await copyCollection('events', `stations/main-station/events`);
        await copyCollection('washPumps', `stations/main-station/washPumps`);
        await copyCollection('washEvents', `stations/main-station/washEvents`);
        await copyCollection('boosterPumps', `stations/main-station/boosterPumps`);
        await copyCollection('boosterInjectors', `stations/main-station/boosterInjectors`);
        await copyCollection('boosterEvents', `stations/main-station/boosterEvents`);
        await copyCollection('daily_sheets', `stations/main-station/daily_sheets`);
        await copyCollection('wash_daily_sheets', `stations/main-station/wash_daily_sheets`);
        await copyCollection('booster_daily_sheets', `stations/main-station/booster_daily_sheets`);
        await copyCollection('monthly_shifts', `stations/main-station/monthly_shifts`);

        const legacyDoc = await getDocs(collection(db, 'station'));
        if (!legacyDoc.empty) {
          const currentDoc = legacyDoc.docs.find(d => d.id === 'current');
          if (currentDoc) {
            const data = currentDoc.data();
            await setDoc(doc(db, 'stations', 'main-station'), {
              id: 'main-station',
              name: data.stationName || 'المحطة الرئيسية',
              operator: data.operator || 'مشغل افتراضي',
              createdAt: Date.now()
            }, { merge: true });
          }
        }

        localStorage.setItem('migration_v2_done', 'true');
        console.log("Migration to multi-station structure completed successfully!");
      } catch (err: any) {
        console.error("Error during migration:", err);
      }
    };

    runMigration();
  }, [selectedStationId]);

  // Real-time listener for Pumps
  useEffect(() => {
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
        });
        setDoc(doc(db, 'stations', selectedStationId, 'pumps', p2Id), {
          id: p2Id,
          name: 'طلمبة عكرة 2',
          status: 'stopped',
          currentStart: null,
          totalSeconds: 0,
          order: Date.now() + 1000
        });
      }
    }, (error) => {
      setErrorMessage(`خطأ في جلب بيانات الطلمبات العكرة: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // Real-time listener for Events
  useEffect(() => {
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
  }, [selectedStationId]);

  // Real-time listener for Station settings
  useEffect(() => {
    const unsubscribe = onSnapshot(doc(db, 'stations', selectedStationId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setStationName(data.name || '');
        // Only set operator from DB if we don't have a logged-in user yet
        if (!localStorage.getItem('currentUser')) {
          setOperator(data.operator || '');
        }
      } else {
        setDoc(doc(db, 'stations', selectedStationId), {
          id: selectedStationId,
          name: 'المحطة الرئيسية',
          operator: 'مشغل افتراضي',
          createdAt: Date.now()
        });
      }
    }, (error) => {
      setErrorMessage(`خطأ في جلب إعدادات المحطة: ${error.message}`);
    });
    return () => unsubscribe();
  }, [selectedStationId]);

  // Real-time listener for Users (seeding if empty)
  useEffect(() => {
    let unsubscribe: () => void;

    if (currentUser?.role === 'admin') {
      // Admin sees ALL users from all stations across the system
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

        // If empty, auto-populate default user (only 1 user per station)
        if (snapshot.empty) {
          const stationObj = stations.find(s => s.id === selectedStationId);
          const stName = stationObj?.name || 'المحطة الحالية';

          if (selectedStationId === 'main-station') {
            // Seed exactly ONE Admin for the main station (the only system-wide admin)
            const adminId = 'default-admin';
            setDoc(doc(db, 'stations', selectedStationId, 'users', adminId), {
              id: adminId,
              username: 'admin',
              name: 'مدير عام المنطقة',
              password: 'admin',
              role: 'admin',
              createdAt: Date.now(),
              stationId: selectedStationId,
              stationName: 'مدير عام المنطقة'
            });
          } else {
            // Seed exactly ONE Operator for any other station
            const opId = `default-op-${selectedStationId}`;
            setDoc(doc(db, 'stations', selectedStationId, 'users', opId), {
              id: opId,
              username: `operator_${selectedStationId.replace(/[^a-zA-Z0-9]/g, '')}`,
              name: `مشغل محطة ${stName}`,
              password: '1234',
              role: 'operator',
              createdAt: Date.now(),
              stationId: selectedStationId,
              stationName: stName
            });
          }
        }
      };

      const unsubAdmin = onSnapshot(defaultAdminRef, (adminSnap) => {
        adminSnapData = adminSnap.exists() ? adminSnap.data() : null;
        handleUpdate(adminSnapData, stationSnapshot);
      }, (error) => {
        console.error("Default admin doc listener error:", error);
      });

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
  }, [selectedStationId, currentUser, stations]);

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

  // Security enforcement: Force non-admin users to stay on their assigned station
  useEffect(() => {
    if (currentUser && currentUser.role !== 'admin') {
      const userStationId = currentUser.stationId;
      if (userStationId && selectedStationId !== userStationId) {
        setSelectedStationId(userStationId);
        localStorage.setItem('selectedStationId', userStationId);
      }
    }
  }, [currentUser, selectedStationId]);

  // Real-time listener for the 24-hour Daily Sheet log
  useEffect(() => {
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
  }, [selectedDate, selectedStationId]);

  // Operational Handlers
  const getPumpLiveSeconds = (pump: Pump) => {
    let total = pump.totalSeconds;
    if (pump.status === 'running' && pump.currentStart) {
      total += (Date.now() - pump.currentStart) / 1000;
    }
    return total;
  };

  const handleTogglePump = async (pumpId: string) => {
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

  const handleExportPDF = () => {
    if (isEmbedded) { setShowPdfModal(true); return; }
    const original = document.getElementById('hourlySection');
    if (!original) return;
    setIsExportingPdf(true);
    document.body.classList.add('exporting-pdf-mode');
    setTimeout(() => {
      const opt = {
        margin: [0.2, 0.3, 0.2, 0.3] as [number, number, number, number],
        filename: `بيان_التشغيل_اليومي_${stationName || 'المحطة'}_${selectedDate}.pdf`,
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2.2, useCORS: true, backgroundColor: '#ffffff', logging: false },
        jsPDF: { unit: 'in' as const, format: 'a4' as const, orientation: 'landscape' as const }
      };
      html2pdf().set(opt).from(original).save().then(() => {
        document.body.classList.remove('exporting-pdf-mode');
        setIsExportingPdf(false);
      }).catch(() => {
        document.body.classList.remove('exporting-pdf-mode');
        setIsExportingPdf(false);
        setErrorMessage("⚠️ عذراً، فشل تصدير ملف PDF تلقائياً.");
      });
    }, 200);
  };

  const handleExportShiftsPDF = () => {
    if (isEmbedded) { setShowPdfModal(true); return; }
    const original = document.getElementById('printableShiftsReport');
    if (!original) return;
    setIsExportingPdf(true);
    document.body.classList.add('exporting-pdf-mode');
    setTimeout(() => {
      const opt = {
        margin: [0.2, 0.3, 0.2, 0.3] as [number, number, number, number],
        filename: `جدول_الورديات_الشهري_${stationName || 'المحطة'}_${selectedMonth}.pdf`,
        image: { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: { scale: 2.2, useCORS: true, backgroundColor: '#ffffff', logging: false },
        jsPDF: { unit: 'in' as const, format: 'a4' as const, orientation: 'portrait' as const }
      };
      html2pdf().set(opt).from(original).save().then(() => {
        document.body.classList.remove('exporting-pdf-mode');
        setIsExportingPdf(false);
      }).catch(() => {
        document.body.classList.remove('exporting-pdf-mode');
        setIsExportingPdf(false);
        setErrorMessage("⚠️ عذراً، فشل تصدير جدول الورديات كملف PDF.");
      });
    }, 200);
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
      <div className={`flex items-center gap-[1.5px] bg-[#0c0f12] border border-[#040608] rounded-lg shadow-inner w-fit font-mono ${compact ? 'p-1 text-xs' : 'p-1.5 text-base'}`} style={{ direction: 'ltr' }}>
        {intPart.padStart(5, '0').split('').map((char, idx) => (
          <span key={idx} className={`bg-[#181c20] text-[#d7f5e2] text-center font-extrabold rounded-sm border-r border-black/30 ${compact ? 'w-[13px] text-[11px]' : 'w-[16px] text-[14px]'}`}>{char}</span>
        ))}
        <span className="text-gray-500 font-bold self-end pb-0.5 px-0.5">.</span>
        <span className={`bg-[#181c20] text-brand-red text-center font-extrabold rounded-sm ${compact ? 'w-[13px] text-[11px]' : 'w-[16px] text-[14px]'}`}>{decPart}</span>
        <span className={`text-text-dim font-sans self-center pl-1.5 pr-0.5 select-none ${compact ? 'text-[9px]' : 'text-[11px]'}`}>ساعة</span>
      </div>
    );
  };

  if (!currentUser) {
    return (
      <>
        {errorMessage && (
          <div className="fixed top-4 left-4 right-4 bg-red-950/90 border border-red-500/40 text-red-200 px-4 py-3 rounded-md z-50 flex justify-between items-center text-sm shadow-2xl max-w-md mx-auto no-print">
            <span>{errorMessage}</span>
            <button onClick={() => setErrorMessage('')} className="text-red-400 font-bold px-2 py-1 text-xs bg-red-950/60 rounded cursor-pointer">إغلاق</button>
          </div>
        )}
        <LoginScreen
          selectedStationId={selectedStationId}
          setSelectedStationId={setSelectedStationId}
          stations={stations}
          users={users}
          onLogin={handleLogin}
          setErrorMessage={setErrorMessage}
          logoUrl={logoUrl}
        />
      </>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8" id="appRoot">
      {/* Unified Premium Dashboard Header */}
      <header className="bg-gradient-to-b from-[#131922] to-[#1a212c] border border-border-custom shadow-2xl rounded-2xl p-6 mb-8 relative overflow-visible no-print" id="mainHeader" dir="rtl">
        {/* Subtle Decorative Grid Glow clipped inside a helper div */}
        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none z-0">
          <div className="absolute top-0 right-0 w-96 h-96 bg-brand-cyan/5 rounded-full blur-3xl -mr-20 -mt-20"></div>
          <div className="absolute bottom-0 left-0 w-80 h-80 bg-brand-amber/5 rounded-full blur-3xl -ml-20 -mb-20"></div>
        </div>
        
        {/* Header Top Section: Logo, Title & Current Station Display Card */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 pb-6 border-b border-border-custom/50 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full overflow-hidden bg-panel/40 border-2 border-brand-cyan/60 p-0.5 flex items-center justify-center shadow-[0_0_20px_rgba(6,182,212,0.15)] shrink-0">
              <img src={logoUrl} alt="Logo" className="w-full h-full object-cover rounded-full" referrerPolicy="no-referrer" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-black text-text-main tracking-wide">معدلات ومؤشرات التشغيل</h1>
                <span className="bg-brand-cyan/10 text-brand-cyan border border-brand-cyan/30 text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider animate-pulse">v2.4 Live</span>
              </div>
              <p className="text-text-dim text-xs sm:text-sm mt-1">منظومة المتابعة الرقمية وإدارة الأحداث اليومية لمحطات مياه الشرب والصرف الصحفي</p>
            </div>
          </div>
          
          {/* Station Status Highlight Card */}
          <div className="w-full lg:w-auto min-w-[280px] bg-[#1d2633] border border-brand-cyan/20 rounded-xl p-4 shadow-lg flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-3 left-3 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-brand-green animate-ping"></span>
              <span className="w-2 h-2 rounded-full bg-brand-green"></span>
              <span className="text-[10px] text-brand-green font-bold">متصل ونشط</span>
            </div>
            
            <div className="space-y-1">
              <span className="text-[10px] text-text-dim font-bold tracking-widest block">المحطة المحددة حالياً:</span>
              <span className="text-lg font-black text-text-main flex items-center gap-1.5 text-brand-cyan drop-shadow-[0_0_10px_rgba(6,182,212,0.2)]">
                <MapPin className="w-5 h-5 shrink-0 text-brand-cyan" />
                {stationName || 'المحطة الرئيسية'}
              </span>
              <div className="flex items-center gap-1.5 text-xs text-text-dim mt-1">
                <span>👤 مدير المحطة:</span>
                <span className="text-text-main font-bold">{operator || 'لم يحدد'}</span>
              </div>
            </div>
          </div>
        </div>
        
        {/* Header Bottom Section: Session Information & Settings Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-6 relative z-10">
          {/* Tile 1: Current Session User */}
          <div className="bg-[#10151d] border border-border-custom/80 hover:border-border-custom rounded-xl p-4 transition-colors flex flex-col justify-between">
            <div className="flex justify-between items-start mb-2">
              <span className="text-[10px] uppercase font-black tracking-widest text-text-dim">المستخدم الحالي</span>
              <Shield className={`w-4 h-4 ${currentUser?.role === 'admin' ? 'text-brand-amber' : 'text-brand-cyan'}`} />
            </div>
            <div>
              <div className="text-sm font-black text-text-main truncate">{currentUser?.name}</div>
              <div className="mt-1.5">
                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${
                  currentUser?.role === 'admin' 
                    ? 'bg-brand-amber/15 text-brand-amber border border-brand-amber/20' 
                    : 'bg-brand-cyan/15 text-brand-cyan border border-brand-cyan/20'
                }`}>
                  {currentUser?.role === 'admin' ? '🔑 مدير المحطة (الأدمن)' : '⚙️ مسؤول الوردية (المناوب)'}
                </span>
              </div>
            </div>
          </div>
          
          {/* Tile 2: Station Selection / Locked Status */}
          <div className={`bg-[#10151d] border border-border-custom/80 hover:border-border-custom rounded-xl p-4 transition-colors relative flex flex-col justify-between ${isStationSelectorOpen ? 'z-30' : 'z-10'}`}>
            <span className="text-[10px] uppercase font-black tracking-widest text-text-dim mb-2 block">المحطة الحالية</span>
            
            {currentUser?.role === 'admin' ? (
              <div className="relative">
                <button 
                  type="button"
                  onClick={() => setIsStationSelectorOpen(!isStationSelectorOpen)}
                  className="w-full bg-panel border border-border-custom text-text-main px-3 py-2 rounded-lg text-xs outline-none flex items-center justify-between font-black cursor-pointer hover:border-brand-cyan/60 transition-colors"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <span className="text-brand-cyan text-xs">📍</span>
                    {stationName || 'المحطة الرئيسية'}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 text-text-dim transition-transform duration-200 ${isStationSelectorOpen ? 'rotate-180' : ''}`} />
                </button>

                {isStationSelectorOpen && (
                  <div className="absolute right-0 left-0 top-full mt-1.5 bg-[#171e28] border border-border-custom rounded-xl shadow-2xl z-50 overflow-hidden py-1" style={{ minWidth: '220px' }}>
                    <div className="max-h-[200px] overflow-y-auto">
                      {stations.map(st => (
                        <div 
                          key={st.id}
                          className={`w-full px-3 py-2.5 text-right flex items-center justify-between text-xs transition-colors cursor-pointer ${
                            selectedStationId === st.id 
                              ? 'bg-brand-cyan/10 text-brand-cyan font-bold' 
                              : 'text-text-main hover:bg-[#202732]'
                          }`}
                          onClick={() => {
                            setSelectedStationId(st.id);
                            localStorage.setItem('selectedStationId', st.id);
                            setIsStationSelectorOpen(false);
                          }}
                        >
                          <div className="flex flex-col gap-0.5 min-w-0 pr-1">
                            <span className="font-bold truncate">{st.name}</span>
                            <span className="text-[10px] text-text-dim truncate">مدير المحطة: {st.operator || '—'}</span>
                          </div>
                          
                          <div className="flex items-center gap-1 shrink-0">
                            {currentUser?.role === 'admin' && (
                              <button 
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShowEditStationModal(st);
                                  setEditStationName(st.name);
                                  setEditStationOperator(st.operator || '');
                                }}
                                className="text-text-dim hover:text-brand-cyan p-1 transition-colors rounded hover:bg-black/20"
                                title="تعديل اسم المحطة والمدير"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {stations.length > 1 && currentUser?.role === 'admin' && (
                              <button 
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShowDeleteStationModal(st);
                                }}
                                className="text-text-dim hover:text-brand-red p-1 transition-colors rounded hover:bg-black/20"
                                title="حذف المحطة"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    
                    <div className="border-t border-border-custom/35 mt-1 pt-1 px-1">
                      <button 
                        type="button"
                        onClick={() => setShowAddStationModal(true)}
                        className="w-full bg-brand-cyan/10 hover:bg-brand-cyan/20 text-brand-cyan text-xs font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        إضافة محطة جديدة
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full bg-panel/30 border border-border-custom/40 text-text-dim px-3 py-2 rounded-lg text-xs flex items-center justify-between font-bold select-none cursor-not-allowed opacity-80">
                <span className="flex items-center gap-1.5 truncate">
                  <span className="text-brand-cyan/60">🔒</span>
                  {stationName || 'المحطة الرئيسية'}
                </span>
                <span className="bg-brand-cyan/15 text-brand-cyan px-2 py-0.5 rounded-full text-[9px] font-bold">مخصصة</span>
              </div>
            )}
          </div>
          
          {/* Tile 3: Station Settings Quick Edit */}
          <div className="bg-[#10151d] border border-border-custom/80 hover:border-border-custom rounded-xl p-4 transition-colors flex flex-col justify-between">
            <span className="text-[10px] uppercase font-black tracking-widest text-text-dim mb-2 block">تعديل بيانات المحطة (للمدير)</span>
            
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <input 
                  id="stationInput" 
                  type="text" 
                  value={stationName} 
                  placeholder="اسم المحطة"
                  disabled={currentUser?.role !== 'admin'}
                  onChange={(e) => { 
                    setStationName(e.target.value); 
                    updateDoc(doc(db, 'stations', selectedStationId), { name: e.target.value }); 
                  }} 
                  title="تعديل اسم المحطة"
                  className={`w-full bg-panel border border-border-custom text-text-main px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none ${
                    currentUser?.role === 'admin' ? 'focus:border-brand-cyan/60' : 'opacity-60 cursor-not-allowed'
                  }`}
                />
              </div>
              <div className="flex-1 min-w-0">
                <input 
                  id="operatorInput" 
                  type="text" 
                  value={operator} 
                  placeholder="مدير المحطة"
                  disabled={currentUser?.role !== 'admin'}
                  onChange={(e) => { 
                    setOperator(e.target.value); 
                    updateDoc(doc(db, 'stations', selectedStationId), { operator: e.target.value }); 
                  }} 
                  title="تعديل اسم المدير"
                  className={`w-full bg-panel border border-border-custom text-text-main px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none ${
                    currentUser?.role === 'admin' ? 'focus:border-brand-cyan/60' : 'opacity-60 cursor-not-allowed'
                  }`}
                />
              </div>
            </div>
          </div>
          
          {/* Tile 4: Session Clock & Signout */}
          <div className="bg-[#10151d] border border-border-custom/80 hover:border-border-custom rounded-xl p-4 transition-colors flex justify-between items-center gap-4">
            <div className="space-y-1">
              <span className="text-[10px] uppercase font-black tracking-widest text-text-dim block">توقيت المنظومة</span>
              <div className="text-xs text-text-main font-mono font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-brand-cyan" />
                <span>{new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="text-[9px] text-text-dim bg-panel border border-border-custom/30 px-1.5 py-0.5 rounded font-sans">محلي</span>
              </div>
            </div>
            
            <button
              onClick={handleLogout}
              className="text-brand-red font-black hover:text-red-300 bg-red-950/10 hover:bg-red-950/30 px-4 py-2.5 rounded-xl border border-red-500/25 cursor-pointer flex items-center gap-2 transition-all text-xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              تسجيل خروج
            </button>
          </div>
        </div>
      </header>

      {errorMessage && (
        <div className="bg-red-950/40 border border-red-500/40 text-red-200 px-4 py-3 rounded-xl mb-6 flex justify-between items-center text-sm no-print">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage('')} className="text-red-400 font-bold px-2 py-1 text-xs bg-red-950/60 rounded cursor-pointer">إغلاق</button>
        </div>
      )}

      {shutdownSuccessMessage && (
        <div className="bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 px-4 py-3.5 rounded-xl mb-6 flex justify-between items-start text-sm no-print animate-pulse" dir="rtl">
          <div>
            <h4 className="font-bold mb-1 text-emerald-400 flex items-center gap-1.5">
              <Check className="w-4 h-4 text-emerald-400" />
              تم إيقاف المحطة بالكامل بنجاح
            </h4>
            <p className="text-xs text-emerald-300/90">{shutdownSuccessMessage}</p>
          </div>
          <button onClick={() => setShutdownSuccessMessage(null)} className="text-emerald-400 font-bold px-2 py-1 text-xs bg-emerald-950/60 rounded cursor-pointer shrink-0">إغلاق</button>
        </div>
      )}

      {/* Emergency Station Shutdown Control Banner */}
      <div className="bg-gradient-to-r from-red-950/45 to-[#120a0d] border border-red-500/30 p-4 rounded-2xl mb-8 flex flex-col md:flex-row items-center justify-between gap-4 shadow-xl no-print" dir="rtl">
        <div className="flex items-center gap-3 text-right">
          <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 shrink-0">
            <AlertTriangle className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h3 className="text-sm font-black text-red-300">التحكم الطارئ: إيقاف المحطة بالكامل</h3>
            <p className="text-[11px] text-text-dim mt-0.5 leading-relaxed">إيقاف فوري وتلقائي لجميع الطلمبات والمعدات وأجهزة حقن الكلور قيد التشغيل حالياً دفعة واحدة لظروف طارئة (مثل انقطاع الكهرباء، تطهير الترعة، أعمال الصيانة).</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setShutdownSuccessMessage(null);
            setShutdownReason('');
            setShowShutdownModal(true);
          }}
          className="px-5 py-2.5 bg-red-600 hover:bg-red-500 text-white font-black text-xs rounded-xl shadow-lg hover:shadow-red-900/30 cursor-pointer flex items-center gap-2 transition-all shrink-0 border border-red-500/20"
        >
          <Power className="w-3.5 h-3.5" />
          إيقاف المحطة بالكامل تلقائياً
        </button>
      </div>

      {/* Professional Segmented Navigation Tabs */}
      <div className="bg-[#0e131b] border border-border-custom/80 p-1.5 rounded-2xl flex flex-wrap gap-1.5 justify-stretch shadow-2xl mb-8 no-print" dir="rtl">
        {(currentUser?.role === 'admin' 
          ? ['report', 'admin_report', 'shifts', 'control', 'filtered', 'wash', 'booster', 'alum', 'treatment', 'users', 'logs', 'backup'] as const
          : ['report', 'shifts', 'control', 'filtered', 'wash', 'booster', 'alum', 'treatment', 'logs'] as const
        ).map((tab) => {
          const isActive = activeTab === tab;
          
          // Custom color accent classes depending on active tab category
          const activeStyles: Record<string, string> = {
            report: 'border-brand-cyan text-brand-cyan bg-brand-cyan/10 shadow-[0_0_15px_rgba(6,182,212,0.15)]',
            admin_report: 'border-rose-500 text-rose-400 bg-rose-500/10 shadow-[0_0_15px_rgba(244,63,94,0.15)]',
            shifts: 'border-brand-amber text-brand-amber bg-brand-amber/10 shadow-[0_0_15px_rgba(245,158,11,0.15)]',
            control: 'border-blue-500 text-blue-400 bg-blue-500/10 shadow-[0_0_15px_rgba(59,130,246,0.15)]',
            filtered: 'border-emerald-500 text-emerald-400 bg-emerald-500/10 shadow-[0_0_15px_rgba(16,185,129,0.15)]',
            wash: 'border-teal-500 text-teal-400 bg-teal-500/10 shadow-[0_0_15px_rgba(20,184,166,0.15)]',
            booster: 'border-amber-500 text-amber-400 bg-amber-500/10 shadow-[0_0_15px_rgba(245,158,11,0.15)]',
            alum: 'border-purple-500 text-purple-400 bg-purple-500/10 shadow-[0_0_15px_rgba(168,85,247,0.15)]',
            treatment: 'border-cyan-400 text-cyan-300 bg-cyan-400/10 shadow-[0_0_15px_rgba(34,211,238,0.15)]',
            users: 'border-brand-amber text-brand-amber bg-brand-amber/10 shadow-[0_0_15px_rgba(245,158,11,0.15)]',
            logs: 'border-brand-cyan text-brand-cyan bg-brand-cyan/10 shadow-[0_0_15px_rgba(6,182,212,0.15)]',
            backup: 'border-brand-amber text-brand-amber bg-brand-amber/10 shadow-[0_0_15px_rgba(245,158,11,0.15)]'
          };

          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl font-bold text-[11px] sm:text-xs xl:text-[13px] border transition-all cursor-pointer text-center whitespace-nowrap flex-1 min-w-[130px] md:flex-initial relative overflow-hidden group ${
                isActive 
                  ? `${activeStyles[tab]} border-t-2 font-black z-10` 
                  : 'border-transparent bg-transparent text-text-dim hover:text-text-main hover:bg-[#151b24]'
              }`}
            >
              {/* Subtle hover line on inactive tabs */}
              {!isActive && (
                <span className="absolute bottom-0 right-0 left-0 h-[2px] bg-border-custom/30 scale-x-0 group-hover:scale-x-100 transition-transform origin-center duration-200"></span>
              )}

              {tab === 'report' && (
                <>
                  <Activity className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-brand-cyan' : 'text-text-dim'}`} />
                  <span>التقرير اليومي</span>
                  {isActive && <span className="w-1.5 h-1.5 rounded-full bg-brand-cyan inline-block animate-pulse shrink-0"></span>}
                </>
              )}
              {tab === 'admin_report' && (
                <>
                  <Building2 className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-rose-400' : 'text-text-dim'}`} />
                  <span>التقرير التحليلي الشامل</span>
                  {isActive && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block animate-pulse shrink-0"></span>}
                </>
              )}
              {tab === 'shifts' && (
                <>
                  <Calendar className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-brand-amber' : 'text-text-dim'}`} />
                  <span>جدول الورديات</span>
                  {isActive && <span className="w-1.5 h-1.5 rounded-full bg-brand-amber inline-block animate-pulse shrink-0"></span>}
                </>
              )}
              {tab === 'control' && (
                <>
                  <Droplet className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-blue-400' : 'text-text-dim'}`} />
                  <span>الطلمبات العكرة</span>
                </>
              )}
              {tab === 'filtered' && (
                <>
                  <Filter className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-emerald-400' : 'text-text-dim'}`} />
                  <span>الطلمبات المرشحة</span>
                </>
              )}
              {tab === 'wash' && (
                <>
                  <Layers className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-teal-400' : 'text-text-dim'}`} />
                  <span>طلمبات الغسيل</span>
                </>
              )}
              {tab === 'booster' && (
                <>
                  <Flame className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-amber-400' : 'text-text-dim'}`} />
                  <span>عنبر الكلور</span>
                </>
              )}
              {tab === 'alum' && (
                <>
                  <FlaskConical className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-purple-400' : 'text-text-dim'}`} />
                  <span>عنبر الشبة</span>
                </>
              )}
              {tab === 'treatment' && (
                <>
                  <Layers className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-cyan-400' : 'text-text-dim'}`} />
                  <span>الفلاتر والمعالجة</span>
                </>
              )}
              {tab === 'users' && (
                <>
                  <User className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-brand-amber' : 'text-text-dim'}`} />
                  <span>المستخدمين</span>
                </>
              )}
              {tab === 'logs' && (
                <>
                  <Database className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-brand-cyan' : 'text-text-dim'}`} />
                  <span>سجل النشاطات</span>
                </>
              )}
              {tab === 'backup' && (
                <>
                  <Database className={`w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-brand-amber' : 'text-text-dim'}`} />
                  <span>النسخ والاسترجاع</span>
                </>
              )}
            </button>
          );
        })}
      </div>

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
              <div className="bg-panel-alt border border-brand-cyan/40 rounded-xl p-3.5 mb-5 flex flex-wrap items-center justify-between gap-3 shadow-md no-print">
                <div className="flex items-center gap-3">
                  <div className="bg-brand-cyan/20 text-brand-cyan p-2.5 rounded-xl border border-brand-cyan/30">
                    <RefreshCw className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-white">🔄 نظام التناوب اليومي للطلمبات العكرة (24 ساعة)</span>
                      <span className="text-[10px] font-bold bg-brand-cyan/15 text-brand-cyan px-2 py-0.5 rounded border border-brand-cyan/30">
                        تبديل آلي يومياً الساعة 08:00 صباحاً 🕒
                      </span>
                    </div>
                    <p className="text-xs text-text-dim mt-1">
                      الطلمبة العكرة العاملة حالياً: <strong className="text-brand-green">{activeRawPump ? activeRawPump.name : 'لا توجد طلمبة تعمل'}</strong>
                      {validRawPumps.length > 1 && nextRawPump && (
                        <span className="mr-3">| الطلمبة التالية في التناوب: <strong className="text-brand-cyan underline">{nextRawPump.name}</strong></span>
                      )}
                    </p>
                  </div>
                </div>

                <button
                  onClick={async () => {
                    const res = await rotatePumpsForType(selectedStationId, 'raw');
                    if (res.success) {
                      logUserActivity('update', 'تشغيل الطلمبات العكرة', `تبديل يدوياً بالتناوب إلى: ${res.nextPumpName}`);
                    } else {
                      alert(res.message);
                    }
                  }}
                  className="btn bg-brand-cyan/20 hover:bg-brand-cyan/30 text-brand-cyan border border-brand-cyan/40 flex items-center gap-2 text-xs font-bold px-3.5 py-2 rounded-lg cursor-pointer transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  تبديل الطلمبة العكرة الآن بالتناوب
                </button>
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
                <div key={pump.id} id={`pump-card-${pump.id}`} className="card bg-gradient-to-b from-panel to-panel-alt border border-border-custom rounded-xl p-3.5 relative shadow-lg overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${isRunning ? 'bg-brand-green shadow-[0_0_8px_1px_rgba(82,193,122,0.6)]' : 'bg-gray-500'}`}></span>
                        <input type="text" value={pump.name} onChange={(e) => handleRenamePump(pump.id, e.target.value)} className="pump-name bg-transparent font-black text-text-main text-sm outline-none w-28" />
                      </div>
                      <div className="flex items-center gap-1">
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${isRunning ? 'bg-brand-green/10 text-brand-green' : 'bg-text-dim/10 text-text-dim'}`}>
                          {isRunning ? 'تعمل' : 'متوقفة'}
                        </span>
                      </div>
                    </div>

                    <div className="mb-3 bg-panel-alt/50 p-2 rounded-lg border border-border-custom/30">
                      <div className="text-[9px] text-text-dim font-bold tracking-wider mb-1">عداد التشغيل:</div>
                      {renderOdometer(getPumpLiveSeconds(pump), true)}
                    </div>

                    <div className="grid grid-cols-3 gap-1 text-[11px] text-center mb-1">
                      <div className="p-1 bg-panel/30 border border-border-custom/20 rounded-lg flex flex-col justify-between">
                        <span className="text-[8px] text-text-dim block">التصرف</span>
                        <div className="flex items-center justify-center gap-0.5 mt-0.5">
                          <input
                            type="number"
                            step="any"
                            value={pump.discharge ?? ''}
                            placeholder="-"
                            title="انقر لتعديل التصرف"
                            onChange={async (e) => {
                              const val = e.target.value === '' ? null : parseFloat(e.target.value);
                              await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), { discharge: val });
                              logUserActivity('edit', 'تغيير مواصفات طلمبة عكرة', `تعديل تصرف الطلمبة العكرة (${pump.name}) إلى: ${val !== null ? `${val} ل/ث` : 'فارغ'}`);
                            }}
                            className="w-10 bg-transparent text-text-main text-center text-[11px] font-black outline-none border-b border-border-custom/30 focus:border-brand-blue"
                          />
                          <span className="text-text-dim text-[8px] block">ل/ث</span>
                        </div>
                      </div>

                      <div className="p-1 bg-panel/30 border border-border-custom/20 rounded-lg flex flex-col justify-between">
                        <span className="text-[8px] text-text-dim block">الضغط</span>
                        <div className="flex items-center justify-center gap-0.5 mt-0.5">
                          <input
                            type="number"
                            step="any"
                            value={pump.pressure ?? ''}
                            placeholder="-"
                            title="انقر لتعديل الضغط"
                            onChange={async (e) => {
                              const val = e.target.value === '' ? null : parseFloat(e.target.value);
                              await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), { pressure: val });
                              logUserActivity('edit', 'تغيير مواصفات طلمبة عكرة', `تعديل ضغط الطلمبة العكرة (${pump.name}) إلى: ${val !== null ? `${val} بار` : 'فارغ'}`);
                            }}
                            className="w-10 bg-transparent text-text-main text-center text-[11px] font-black outline-none border-b border-border-custom/30 focus:border-brand-blue"
                          />
                          <span className="text-text-dim text-[8px] block">بار</span>
                        </div>
                      </div>

                      <div className="p-1 bg-panel/30 border border-border-custom/20 rounded-lg flex flex-col justify-between">
                        <span className="text-[8px] text-text-dim block">الأمبير</span>
                        <div className="flex items-center justify-center gap-0.5 mt-0.5">
                          <input
                            type="number"
                            step="any"
                            value={pump.amperage ?? ''}
                            placeholder="-"
                            title="انقر لتعديل الأمبير"
                            onChange={async (e) => {
                              const val = e.target.value === '' ? null : parseFloat(e.target.value);
                              await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), { amperage: val });
                              logUserActivity('edit', 'تغيير مواصفات طلمبة عكرة', `تعديل أمبير الطلمبة العكرة (${pump.name}) إلى: ${val !== null ? `${val} أمبير` : 'فارغ'}`);
                            }}
                            className="w-10 bg-transparent text-text-main text-center text-[11px] font-black outline-none border-b border-border-custom/30 focus:border-brand-blue"
                          />
                          <span className="text-text-dim text-[8px] block">أمبير</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 mt-3 border-t border-border-custom/20 pt-2.5">
                    <div className="flex justify-between items-center gap-2">
                      <button
                        onClick={async () => {
                          const targetCat = isNileSection ? 'main' : 'nile_intake';
                          await updateDoc(doc(db, 'stations', selectedStationId, 'pumps', pump.id), {
                            category: targetCat,
                            isNileIntake: targetCat === 'nile_intake'
                          });
                          logUserActivity('update', 'تغيير قسم طلمبة', `نقل الطلمبة ${pump.name} إلى ${targetCat === 'nile_intake' ? 'قسم مأخذ النيل' : 'القسم الرئيسي'}`);
                        }}
                        className="text-[9px] font-bold text-brand-cyan hover:underline bg-brand-cyan/10 px-2 py-0.5 rounded cursor-pointer"
                        title="تغيير القسم"
                      >
                        {isNileSection ? 'نقل للقسم الرئيسي ←' : 'نقل لمأخذ النيل ←'}
                      </button>
                      <div className="flex gap-1 shrink-0">
                        <button onClick={() => handleTogglePump(pump.id)} className={`btn px-2.5 py-1 text-[10px] font-black rounded-md flex items-center gap-1 cursor-pointer ${isRunning ? 'bg-brand-red text-[#380a0a]' : 'bg-brand-green text-[#08301a]'}`}>{isRunning ? 'إيقاف' : 'تشغيل'}</button>
                        <button onClick={() => handleDeletePump(pump.id, pump.name)} className="p-1 text-text-dim hover:text-brand-red cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                    <div className="text-[9px] text-text-dim truncate leading-tight">
                      {lastEvent ? `${lastEvent.type === 'start' ? 'بدأ: ' : 'إيقاف: '} ${formatDateTime(lastEvent.timestamp)}` : 'لا أحداث'}
                    </div>
                  </div>
                </div>
              );
            };

            return (
              <div className="space-y-8 mb-10 no-print">
                {/* 🌊 SECTION 1: NILE INTAKE RAW WATER PUMPS */}
                <section className="bg-gradient-to-b from-blue-950/40 via-panel-alt/60 to-panel border-2 border-brand-cyan/40 rounded-2xl p-5 shadow-xl">
                  <div className="flex flex-wrap items-center justify-between gap-4 mb-5 pb-3 border-b border-brand-cyan/20">
                    <div className="flex items-center gap-3">
                      <div className="p-3 bg-brand-cyan/20 text-brand-cyan rounded-xl border border-brand-cyan/40 shadow-inner">
                        <Waves className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-base sm:text-lg font-black text-white tracking-wide">
                            🌊 قسم طلمبات عكرة مأخذ النيل
                          </h2>
                          <span className="text-[10px] font-black bg-brand-cyan/20 text-brand-cyan border border-brand-cyan/40 px-3 py-0.5 rounded-full">
                            مأخذ النيل الرئيسي
                          </span>
                        </div>
                        <p className="text-xs text-text-dim mt-0.5">
                          إدارة وطلمبات سحب المياه العكرة الخاصة بمأخذ النيل
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button 
                        onClick={() => handleAddPump('nile_intake')} 
                        className="btn bg-brand-cyan text-[#0d2530] flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-lg shadow cursor-pointer transition-all hover:brightness-110"
                      >
                        <Plus className="w-4 h-4" /> إضافة طلمبة عكرة لمأخذ النيل
                      </button>
                      <div className="bg-panel/80 px-3.5 py-1.5 rounded-xl border border-border-custom text-xs font-bold text-brand-cyan">
                        عدد الطلمبات: {nilePumps.length}
                      </div>
                    </div>
                  </div>

                  {nilePumps.length > 0 ? (
                    <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                      {nilePumps.map(p => renderPumpCard(p, true))}
                    </main>
                  ) : (
                    <div className="text-center py-8 bg-panel/30 border border-dashed border-brand-cyan/30 rounded-xl p-6">
                      <p className="text-text-dim text-xs font-bold mb-3">لا توجد طلمبات عكرة مضافة في قسم مأخذ النيل حالياً</p>
                      <button 
                        onClick={() => handleAddPump('nile_intake')} 
                        className="btn bg-brand-cyan/20 hover:bg-brand-cyan/30 text-brand-cyan border border-brand-cyan/40 text-xs font-bold px-4 py-2 rounded-lg cursor-pointer transition-all inline-flex items-center gap-2"
                      >
                        <Plus className="w-4 h-4" /> إضافة أول طلمبة عكرة لمأخذ النيل
                      </button>
                    </div>
                  )}
                </section>

                {/* 💧 SECTION 2: MAIN RAW WATER PUMPS */}
                <section className="bg-panel/40 border border-border-custom rounded-2xl p-5 shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-4 mb-5 pb-3 border-b border-border-custom/40">
                    <div className="flex items-center gap-3">
                      <div className="p-3 bg-brand-blue/20 text-brand-blue rounded-xl border border-brand-blue/40 shadow-inner">
                        <Droplet className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-base sm:text-lg font-black text-white tracking-wide">
                            💧 قسم الطلمبات العكرة الرئيسية
                          </h2>
                          <span className="text-[10px] font-black bg-brand-blue/20 text-brand-blue border border-brand-blue/40 px-3 py-0.5 rounded-full">
                            القسم الرئيسي
                          </span>
                        </div>
                        <p className="text-xs text-text-dim mt-0.5">
                          متابعة وتشغيل الطلمبات العكرة المباشرة للمحطة
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button 
                        onClick={() => handleAddPump('main')} 
                        className="btn bg-brand-cyan text-[#0d2530] flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-lg shadow cursor-pointer transition-all hover:brightness-110"
                      >
                        <Plus className="w-4 h-4" /> إضافة طلمبة عكرة رئيسية
                      </button>
                      <button onClick={handleExportDailySheetCsv} className="btn bg-brand-green/20 text-brand-green border border-brand-green/40 flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg cursor-pointer"><Download className="w-3.5 h-3.5" /> مخطط اليوم (CSV)</button>
                      <button onClick={handleExportCsv} className="btn bg-panel-alt border border-border-custom text-text-main flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg cursor-pointer"><Download className="w-3.5 h-3.5 text-brand-amber" /> الأحداث (CSV)</button>
                    </div>
                  </div>

                  {mainPumps.length > 0 ? (
                    <main className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                      {mainPumps.map(p => renderPumpCard(p, false))}
                    </main>
                  ) : (
                    <div className="text-center py-8 bg-panel/30 border border-dashed border-border-custom rounded-xl p-6">
                      <p className="text-text-dim text-xs font-bold mb-3">لا توجد طلمبات عكرة مضافة في القسم الرئيسي حالياً</p>
                      <button 
                        onClick={() => handleAddPump('main')} 
                        className="btn bg-panel-alt border border-border-custom text-text-main text-xs font-bold px-4 py-2 rounded-lg cursor-pointer transition-all inline-flex items-center gap-2"
                      >
                        <Plus className="w-4 h-4" /> إضافة طلمبة عكرة رئيسية
                      </button>
                    </div>
                  )}
                </section>
              </div>
            );
          })()}

          <AnalyticsDashboard pumps={pumps} events={events} dailySheet={dailySheet} selectedDate={selectedDate} getPumpActiveMinutesInInterval={getPumpActiveMinutesInInterval} getPumpDisplayValues={getPumpDisplayValues} getRowTotalFlow={getRowTotalFlow} getRowTotalAmps={getRowTotalAmps} />

          {/* 24-Hour Table Grid */}
          <section className="bg-panel/40 border border-border-custom rounded-xl p-5 mb-8" id="hourlySection">
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-border-custom/50 pb-4 mb-5 no-print">
              <div>
                <h2 className="text-base font-extrabold text-text-main flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-brand-cyan" />
                  مخطط وبيان التشغيل اليومي للطلمبات العكرة (٢٤ ساعة)
                </h2>
                <p className="text-text-dim text-xs mt-0.5">جدول التشغيل التفصيلي لتسجيل الأحمال والتدفقات والملاحظات ساعة بساعة</p>
              </div>
              <div className="flex items-center gap-3">
                <button onClick={handleAutoFillFromEvents} className="btn bg-brand-cyan/15 border border-brand-cyan/30 text-brand-cyan text-xs font-bold px-3 py-1.5 rounded-md">تعبئة الساعات المتوقفة</button>
                <button onClick={handleExportPDF} className="btn bg-brand-green/15 border border-brand-green/30 text-brand-green text-xs font-bold px-3 py-1.5 rounded-md">تصدير PDF</button>
                <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value || getTodayStr())} className="bg-panel-alt border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none focus:ring-1 focus:ring-brand-blue" />
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border-custom" dir="rtl">
              <table className="w-full text-xs text-center border-collapse">
                <thead className="bg-[#dbe8fb] text-[#0a1c3d] border-b-2 border-black font-sans select-none">
                  <tr className="border-b border-black">
                    <th rowSpan={3} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[80px] sticky right-0 bg-[#dbe8fb] z-20">
                      الساعة
                    </th>
                    <th rowSpan={3} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[120px]">
                      التصرف الكلي (ل/ث)
                    </th>
                    <th colSpan={4} className="p-2 border-l border-black text-center align-middle font-black text-xs">
                      اللوحة الكهربية
                    </th>
                    {pumps.map((pump) => (
                      <th key={pump.id} colSpan={2} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[150px]">
                        <div className="flex items-center gap-1 font-black justify-center">
                          <span>{pump.name}</span>
                        </div>
                        <div className="flex flex-wrap justify-center items-center gap-x-1.5 text-[9.5px] text-[#233a5e] font-extrabold mt-0.5">
                          {pump.discharge !== undefined && pump.discharge !== null && <span>({pump.discharge} لتر/ث)</span>}
                          {pump.pressure !== undefined && pump.pressure !== null && <span>({pump.pressure} بار)</span>}
                          {pump.amperage !== undefined && pump.amperage !== null && <span>({pump.amperage} أ)</span>}
                        </div>
                      </th>
                    ))}
                    {pumps.length === 0 && (
                      <th colSpan={2} className="p-2 border-l border-black text-center align-middle font-black text-xs min-w-[150px] italic text-[#7f1d1d]">
                        لا توجد طلمبات عكرة مضافة بعد
                      </th>
                    )}
                    <th rowSpan={3} className="p-2 text-center align-middle font-black text-xs min-w-[220px]">
                      ملاحظات التشغيل
                    </th>
                  </tr>
                  <tr className="border-b border-black">
                    <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[70px]">فولت (V)</th>
                    <th colSpan={3} className="p-1 border-l border-black text-center align-middle font-black text-[10px]">الامبيـــــر</th>
                    {pumps.map((pump) => (
                      <Fragment key={pump.id}>
                        <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">تصرف (ل/ث)</th>
                        <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px]">أمبير (A)</th>
                      </Fragment>
                    ))}
                    {pumps.length === 0 && (
                      <>
                        <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px] opacity-50">-</th>
                        <th rowSpan={2} className="p-1 border-l border-black text-center align-middle font-black text-[10px] min-w-[75px] opacity-50">-</th>
                      </>
                    )}
                  </tr>
                  <tr className="border-b border-black">
                    <th className="p-1 border-l border-black text-center align-middle font-black text-[9px] min-w-[50px]">وجه (1)</th>
                    <th className="p-1 border-l border-black text-center align-middle font-black text-[9px] min-w-[50px]">وجه (2)</th>
                    <th className="p-1 border-l border-black text-center align-middle font-black text-[9px] min-w-[50px]">وجه (3)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-custom/50">
                  {dailySheet?.rows.map((row, rowIndex) => {
                    return (
                      <tr key={rowIndex} className="hover:bg-white/[0.02] transition-colors h-9">
                        <td className="p-1.5 border-l border-border-custom text-center font-bold text-brand-blue bg-panel-alt/90 text-[11px] select-none sticky right-0 z-10">
                          {row.hourLabel}
                        </td>
                        <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/25 text-brand-blue font-black text-xs">
                          <div className="w-full h-full flex items-center justify-center">
                            {getRowTotalFlow(row)}
                          </div>
                        </td>
                        <td className="p-0 border-l border-border-custom h-9">
                          <EditableCell value={row.voltage} onChange={(val) => handleCellChange(rowIndex, 'voltage', val)} placeholder="-" />
                        </td>
                        <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                          <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                        </td>
                        <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                          <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                        </td>
                        <td className="p-0 border-l border-border-custom h-9 text-center bg-panel-alt/10 text-brand-amber font-black text-xs">
                          <div className="w-full h-full flex items-center justify-center">{getRowTotalAmps(row)}</div>
                        </td>
                        {pumps.map((pump) => {
                          const { flow, amps, activeMins, wasRunning } = getPumpDisplayValues(row, pump);
                          const cellBg = wasRunning ? 'bg-[#5b8def]/[0.08] border-b-2 border-b-brand-blue/30' : '';
                          const cellTitle = wasRunning
                            ? `⏱️ الطلمبة مسجل تشغيلها لمدة ${activeMins} دقيقة خلال هذه الساعة`
                            : `⏱️ الطلمبة كانت متوقفة خلال هذه الساعة`;
                          return (
                            <Fragment key={pump.id}>
                              <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                                <EditableCell value={flow} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'flow', val)} placeholder="-" />
                                {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-blue animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                              </td>
                              <td className={`p-0 border-l border-border-custom h-9 relative transition-all duration-300 ${cellBg}`} title={cellTitle}>
                                <EditableCell value={amps} onChange={(val) => handlePumpCellChange(rowIndex, pump.id, 'amps', val)} placeholder="-" />
                                {wasRunning && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-blue animate-pulse" title={`تشغيل: ${activeMins} دقيقة`} />}
                              </td>
                            </Fragment>
                          );
                        })}
                        {pumps.length === 0 && (
                          <>
                            <td className="p-0 border-l border-border-custom h-9 bg-panel/20 text-text-dim text-center">-</td>
                            <td className="p-0 border-l border-border-custom h-9 bg-panel/20 text-text-dim text-center">-</td>
                          </>
                        )}
                        <td className="p-0 h-9">
                          <EditableCell value={row.notes} onChange={(val) => handleCellChange(rowIndex, 'notes', val)} placeholder="أضف ملاحظات..." className="text-right px-2" />
                        </td>
                      </tr>
                    );
                  })}
                  {(!dailySheet || dailySheet.rows.length === 0) && (
                    <tr>
                      <td colSpan={7 + (pumps.length > 0 ? pumps.length * 2 : 2)} className="py-8 text-center text-text-dim text-xs">جاري تحميل مخطط التشغيل اليومي...</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Events Log List */}
          <section className="bg-panel/40 border border-border-custom rounded-xl p-5 no-print" id="eventsSection">
            <div className="border-b border-border-custom/50 pb-4 mb-5">
              <h2 className="text-base font-extrabold text-text-main flex items-center gap-2"><Activity className="w-5 h-5 text-brand-cyan" /> سجل الأحداث والعمليات</h2>
            </div>
            <div className="flex flex-wrap gap-4 items-center mb-4">
              <select value={filterPumpId} onChange={(e) => setFilterPumpId(e.target.value)} className="bg-panel border border-border-custom text-text-main p-1.5 rounded-md text-xs font-bold outline-none"><option value="all">كل الطلمبات العكرة</option>{pumps.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}</select>
              <input type="text" placeholder="البحث في الملاحظات أو المديرين..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="bg-panel border border-border-custom text-text-main px-3 py-1.5 rounded-md text-xs outline-none flex-1" />
            </div>
            <div className="overflow-x-auto rounded-lg border border-border-custom/80 bg-panel">
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-panel-alt"><th className="py-3 px-4 font-bold text-text-dim">الطلمبة العكرة</th><th className="py-3 px-4 font-bold text-text-dim text-center">الحدث</th><th className="py-3 px-4 font-bold text-text-dim">ساعة التشغيل</th><th className="py-3 px-4 font-bold text-text-dim">ساعة التوقف</th><th className="py-3 px-4 font-bold text-text-dim">اجمالي ساعات التشغيل</th><th className="py-3 px-4 font-bold text-text-dim">مدير المحطة</th><th className="py-3 px-4 font-bold text-text-dim">ملاحظات فنية</th><th className="py-3 px-4 border-b border-border-custom w-12"></th></tr>
                </thead>
                <tbody>
                  {filteredEvents.map((e) => {
                    const details = getEventDetails(e);
                    return (
                      <tr key={e.id} className="border-b border-border-custom/40 last:border-none">
                        <td className="py-3 px-4 font-bold text-text-main">{e.pumpName}</td>
                        <td className="py-3 px-4 text-center"><span className="inline-block text-[10px] font-extrabold px-2.5 py-0.5 rounded-full">{e.type === 'start' ? 'تشغيل' : 'إيقاف'}</span></td>
                        <td className="py-3 px-4 text-text-main font-semibold">{details.startTime}</td>
                        <td className="py-3 px-4 text-text-main font-semibold">{details.stopTime}</td>
                        <td className="py-3 px-4 text-brand-cyan font-bold font-mono">{details.duration}</td>
                        <td className="py-3 px-4 text-text-main font-medium">{e.operator || '—'}</td>
                        <td className="py-3 px-4 text-text-dim">{e.note || '—'}</td>
                        <td className="py-3 px-4 text-left"><button onClick={() => handleDeleteEvent(e.id)} className="text-text-dim hover:text-brand-red">✕</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {activeTab === 'report' && (
        <DailyReportTab dailySheet={dailySheet} selectedDate={selectedDate} setSelectedDate={setSelectedDate} stationName={stationName} operator={operator} pumps={pumps} events={events} isEmbedded={isEmbedded} setErrorMessage={setErrorMessage} getPumpActiveMinutesInInterval={getPumpActiveMinutesInInterval} getPumpDisplayValues={getPumpDisplayValues} getRowTotalFlow={getRowTotalFlow} getRowTotalAmps={getRowTotalAmps} logoUrl={logoUrl} formatMinutesToArabic={formatMinutesToArabic} isTimestampOnSelectedDate={isTimestampOnSelectedDate} getEventDetails={getEventDetails} setActiveTab={setActiveTab} selectedStationId={selectedStationId} />
      )}

      {activeTab === 'shifts' && (
        <ShiftsTab stationName={stationName} setErrorMessage={setErrorMessage} selectedMonth={selectedMonth} setSelectedMonth={setSelectedMonth} handleExportShiftsPDF={handleExportShiftsPDF} isExportingPdf={isExportingPdf} selectedStationId={selectedStationId} />
      )}

      {activeTab === 'wash' && (
        <WashPumpsTab operator={operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} />
      )}

      {activeTab === 'filtered' && (
        <FilteredPumpsTab operator={operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} selectedDate={selectedDate} setSelectedDate={setSelectedDate} />
      )}

      {activeTab === 'booster' && (
        <BoosterChlorinePumpsTab operator={operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} />
      )}

      {activeTab === 'alum' && (
        <AlumHouseTab operator={currentUser?.name || operator} stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} />
      )}

      {activeTab === 'treatment' && (
        <TreatmentUnitsTab stationName={stationName} setErrorMessage={setErrorMessage} selectedStationId={selectedStationId} />
      )}

      {activeTab === 'users' && currentUser?.role === 'admin' && (
        <UsersTab 
          selectedStationId={selectedStationId} 
          users={users} 
          currentUser={currentUser} 
          setErrorMessage={setErrorMessage} 
          stations={stations}
        />
      )}

      {activeTab === 'logs' && (
        <LogsTab 
          selectedStationId={selectedStationId} 
          currentUser={currentUser} 
          setErrorMessage={setErrorMessage} 
        />
      )}

      {activeTab === 'admin_report' && currentUser?.role === 'admin' && (
        <AdminReportTab 
          stations={stations}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          currentUser={currentUser}
          setErrorMessage={setErrorMessage}
        />
      )}

      {activeTab === 'backup' && currentUser?.role === 'admin' && (
        <BackupRestoreTab 
          selectedStationId={selectedStationId} 
          stations={stations} 
          currentUser={currentUser}
        />
      )}

      {/* Footer corporate logo and labels */}
      <footer className="w-full text-center text-[10px] text-text-dim mt-8 pt-6 border-t border-border-custom/50 z-10 leading-loose no-print" dir="rtl">
        <p>© ٢٠٢٦ الشركة القابضة لمياه الشرب والصرف الصحي - قطاع تكنولوجيا المعلومات</p>
        <p>التطوير التقني والتشغيلي الموحد للمحطات والشبكات الرقمية</p>
        <p className="font-bold text-brand-cyan mt-1">برمجة وتطوير مهندس هاني البسيوني</p>
      </footer>

      {/* Modals */}
      {stopPumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" id="stopPumpModal">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إيقاف تشغيل "{stopPumpModal.name}"</h3>
            <textarea placeholder="ملاحظات فنية (اختياري)..." value={stopNote} onChange={(e) => setStopNote(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none min-h-[80px]" />
            <div className="flex justify-end gap-2.5 mt-4">
              <button onClick={() => setStopPumpModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmStopPump} className="btn bg-brand-red text-[#380a0a] px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الإيقاف</button>
            </div>
          </div>
        </div>
      )}

      {deletePumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف طلمبة عكرة</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف "{deletePumpModal.name}"؟</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setDeletePumpModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeletePump} className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {deleteEventModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف حدث من السجل</h3>
            <p className="text-text-dim text-xs mb-4">هل تريد حذف هذا الحدث من السجل نهائياً؟</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setDeleteEventModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmDeleteEvent} className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {showPdfModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">تصدير الجدول كـ PDF</h3>
            <p className="text-text-dim text-xs mb-4">تمنع المتصفحات الطباعة من داخل إطارات المعاينة المدمجة. يرجى تفعيل علامة تبويب جديدة أو حفظ كـ PDF.</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setShowPdfModal(false)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={() => { setShowPdfModal(false); window.print(); }} className="btn bg-brand-green text-[#052912] px-5 py-2 rounded-md text-xs font-extrabold cursor-pointer">طباعة وتصدير</button>
            </div>
          </div>
        </div>
      )}

      {showAddPumpModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إضافة طلمبة عكرة جديدة للمحطة</h3>
            <div className="space-y-4 mb-5 text-xs">
              <div>
                <label className="block text-text-dim mb-1 font-bold">تحديد قسم الطلمبة العكرة:</label>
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
                  className="w-full bg-panel-alt border border-brand-cyan/40 text-text-main px-3 py-2 rounded-md text-sm outline-none font-bold"
                >
                  <option value="main">القسم الرئيسي (طلمبة عكرة عادية / رئيسية)</option>
                  <option value="nile_intake">🌊 قسم مأخذ النيل (طلمبة عكرة مأخذ النيل)</option>
                </select>
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">اسم الطلمبة العكرة:</label>
                <input type="text" placeholder="مثال: طلمبة عكرة ٣" value={newPumpName} onChange={(e) => setNewPumpName(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none" />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">تصرف الطلمبة العكرة (لتر/ثانية):</label>
                <input type="number" step="any" placeholder="مثال: ٢٥" value={newPumpDischarge} onChange={(e) => setNewPumpDischarge(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none text-left" dir="ltr" />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">ضغط الطلمبة العكرة (بار):</label>
                <input type="number" step="any" placeholder="مثال: ٤" value={newPumpPressure} onChange={(e) => setNewPumpPressure(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none text-left" dir="ltr" />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">أمبير الطلمبة العكرة (أمبير):</label>
                <input type="number" step="any" placeholder="مثال: ٥٠" value={newPumpAmperage} onChange={(e) => setNewPumpAmperage(e.target.value)} className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none text-left" dir="ltr" />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setShowAddPumpModal(false)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={confirmAddPump} className="btn bg-brand-cyan text-[#0d2530] px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الإضافة</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Station Modal */}
      {showAddStationModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">إضافة محطة جديدة</h3>
            <div className="space-y-4 mb-5 text-xs">
              <div>
                <label className="block text-text-dim mb-1 font-bold">اسم المحطة الجديدة:</label>
                <input 
                  type="text" 
                  placeholder="مثال: محطة مياه أكتوبر" 
                  value={newStationName} 
                  onChange={(e) => setNewStationName(e.target.value)} 
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none" 
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setShowAddStationModal(false)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={handleAddStation} className="btn bg-brand-cyan text-[#0d2530] px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الإضافة</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Station Confirmation Modal */}
      {showDeleteStationModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-base font-extrabold text-text-main mb-2">حذف المحطة</h3>
            <p className="text-text-dim text-xs mb-4">هل أنت متأكد من رغبتك في حذف محطة "{showDeleteStationModal.name}" بالكامل؟ سيؤدي ذلك إلى حذف كافة بيانات التشغيل الخاصة بها.</p>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setShowDeleteStationModal(null)} className="btn bg-[#242a32] border border-[#3a4149] text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={() => handleDeleteStation(showDeleteStationModal)} className="btn bg-brand-red text-white px-4 py-2 rounded-md text-xs font-bold cursor-pointer">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Station Modal */}
      {showEditStationModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-border-custom rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <div className="flex items-center gap-2 mb-3">
              <Edit3 className="w-5 h-5 text-brand-cyan" />
              <h3 className="text-base font-extrabold text-text-main">تعديل بيانات المحطة</h3>
            </div>
            <div className="space-y-4 mb-5 text-xs">
              <div>
                <label className="block text-text-dim mb-1 font-bold">اسم المحطة:</label>
                <input 
                  type="text" 
                  placeholder="أدخل اسم المحطة الجديد..." 
                  value={editStationName} 
                  onChange={(e) => setEditStationName(e.target.value)} 
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:border-brand-cyan" 
                />
              </div>
              <div>
                <label className="block text-text-dim mb-1 font-bold">اسم مدير المحطة:</label>
                <input 
                  type="text" 
                  placeholder="أدخل اسم المدير..." 
                  value={editStationOperator} 
                  onChange={(e) => setEditStationOperator(e.target.value)} 
                  className="w-full bg-panel-alt border border-border-custom text-text-main px-3 py-2 rounded-md text-sm outline-none focus:border-brand-cyan" 
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <button onClick={() => setShowEditStationModal(null)} className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2 rounded-md text-xs font-bold cursor-pointer">إلغاء</button>
              <button onClick={handleSaveStationEdit} className="btn bg-brand-cyan text-[#0d2530] px-4 py-2 rounded-md text-xs font-bold cursor-pointer flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                حفظ التعديلات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Emergency Station Shutdown Modal */}
      {showShutdownModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4" dir="rtl">
          <div className="bg-panel border border-red-500/35 rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex items-center gap-3 text-red-400 mb-4">
              <AlertTriangle className="w-6 h-6 animate-pulse" />
              <h3 className="text-base font-black text-text-main">تأكيد إيقاف المحطة بالكامل تلقائياً</h3>
            </div>
            
            <p className="text-text-dim text-xs mb-4 leading-relaxed">
              تنبيه: سيؤدي هذا الإجراء إلى إيقاف تشغيل <strong>جميع المعدات قيد العمل حالياً بالمحطة دفعة واحدة</strong>، بما في ذلك الطلمبات العكرة، طلمبات المرشحة، طلمبات الغسيل والبلاورات، طلمبات البوستر، وأجهزة حقن الكلور. سيتم حساب وتسجيل فترات التشغيل بدقة وتسجيل الأحداث بشكل تلقائي في السجل.
            </p>

            <div className="mb-5">
              <label className="block text-xs font-bold text-text-main mb-2">يرجى تحديد سبب الإيقاف الكامل للمحطة:</label>
              <div className="space-y-2">
                {[
                  { id: 'power_outage', label: 'انقطاع التيار الكهربائي' },
                  { id: 'canal_cleaning', label: 'التطهير في الترعة (المجرى المائي)' },
                  { id: 'network_maintenance', label: 'صيانة بالشبكات الخارجية' },
                  { id: 'internal_maintenance', label: 'صيانة داخلية بالمحطة' }
                ].map((reason) => (
                  <label 
                    key={reason.id} 
                    className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                      shutdownReason === reason.id 
                        ? 'bg-red-500/10 border-red-500/50 text-red-200 font-bold' 
                        : 'bg-panel-alt border-border-custom hover:bg-[#1a2332] text-text-dim'
                    }`}
                  >
                    <input 
                      type="radio" 
                      name="shutdown_reason" 
                      value={reason.id} 
                      checked={shutdownReason === reason.id}
                      onChange={() => setShutdownReason(reason.id)}
                      className="accent-red-500 cursor-pointer w-4 h-4"
                    />
                    <span className="text-xs">{reason.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2.5">
              <button 
                type="button"
                onClick={() => setShowShutdownModal(false)} 
                className="btn bg-panel-alt border border-border-custom text-text-main px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء وتراجع
              </button>
              <button 
                type="button"
                disabled={!shutdownReason}
                onClick={() => handleShutdownEntireStation(shutdownReason)} 
                className={`btn px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all ${
                  shutdownReason 
                    ? 'bg-red-600 hover:bg-red-500 text-white cursor-pointer shadow-lg hover:shadow-red-900/40' 
                    : 'bg-red-950/20 text-red-500/40 border border-red-500/10 cursor-not-allowed'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                تأكيد الإيقاف التلقائي الشامل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shutdown Action Loading overlay */}
      {shutdownLoading && (
        <div className="fixed inset-0 bg-black/85 flex flex-col items-center justify-center z-50 p-4" dir="rtl">
          <div className="relative mb-6">
            <div className="w-16 h-16 rounded-full border-4 border-red-500/20 border-t-red-600 animate-spin"></div>
            <div className="absolute inset-0 flex items-center justify-center">
              <Power className="w-6 h-6 text-red-500 animate-pulse" />
            </div>
          </div>
          <h3 className="text-sm font-black text-text-main text-center max-w-xs leading-relaxed">{shutdownLoadingText}</h3>
          <p className="text-[10px] text-text-dim mt-2 text-center">يرجى الانتظار، يتم الآن مزامنة وتحديث حالة جميع معدات المحطة بدقة وسرعة...</p>
        </div>
      )}
    </div>
  );
}
