/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Station {
  id: string;
  name: string;
  operator: string;
  createdAt: number;
  stationName?: string;
  lastRawRotationDate?: string;
  lastRawRotationTimestamp?: number;
  lastFilteredRotationDate?: string;
  lastFilteredRotationTimestamp?: number;
}

export type TabPermissionKey =
  | 'report'
  | 'admin_report'
  | 'shifts'
  | 'control'
  | 'filtered'
  | 'wash'
  | 'booster'
  | 'alum'
  | 'treatment'
  | 'users'
  | 'permissions'
  | 'logs'
  | 'backup';

export type ActionPermissionKey =
  | 'togglePumps'
  | 'addDeleteEquipment'
  | 'editEquipmentSpecs'
  | 'editHourlySheets'
  | 'rotatePumps'
  | 'manageShifts'
  | 'manageTreatmentUnits'
  | 'exportAndPrint'
  | 'emergencyShutdown'
  | 'switchStations'
  | 'editStationInfo'
  | 'deleteLogs';

export interface UserPermissions {
  tabs: Record<TabPermissionKey, boolean>;
  actions: Record<ActionPermissionKey, boolean>;
}

export interface AppUser {
  id: string;
  username: string;
  name: string;
  password?: string;
  passwordHash?: string;
  role: 'admin' | 'operator';
  createdAt: number;
  stationId?: string;
  stationName?: string;
  path?: string;
  permissions?: {
    tabs?: Partial<Record<TabPermissionKey, boolean>>;
    actions?: Partial<Record<ActionPermissionKey, boolean>>;
  };
}

export interface CloudUserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'operator';
  status: 'active' | 'suspended';
  assignedStationId: string;
  accessScope?: 'station' | 'all';
  permissions?: {
    tabs?: Partial<Record<TabPermissionKey, boolean>>;
    actions?: Partial<Record<ActionPermissionKey, boolean>>;
  };
}

export interface Pump {
  id: string;
  name: string;
  status: 'running' | 'stopped' | 'maintenance' | 'out_of_service';
  currentStart: number | null;
  totalSeconds: number;
  order?: number;
  discharge?: number | null;
  pressure?: number | null;
  amperage?: number | null;
  category?: 'nile_intake' | 'main';
  isNileIntake?: boolean;
  wasPausedForBackwash?: boolean;
}

export interface ChlorineInjector {
  id: string;
  name: string;
  status: 'running' | 'stopped';
  currentStart: number | null;
  totalSeconds: number;
  dose: number | null; // dosage in kg/hour
  order?: number;
}

export interface PumpEvent {
  id: string;
  pumpId: string;
  pumpName: string;
  type: 'start' | 'stop' | 'add' | 'delete';
  timestamp: number;
  operator: string;
  note: string;
  isInjector?: boolean;
}

export interface HourlyLog {
  [dateStr: string]: {
    [pumpId: string]: boolean[];
  };
}

export interface DailySheetRow {
  hourLabel: string;
  totalFlow: string;
  voltage: string;
  ampPhase1: string;
  ampPhase2: string;
  ampPhase3: string;
  pump1Flow: string;
  pump1Amps: string;
  pump2Flow: string;
  pump2Amps: string;
  pump3Flow: string;
  pump3Amps: string;
  pumpsData?: {
    [pumpId: string]: {
      flow: string;
      amps: string;
    };
  };
  injectorsData?: {
    [injectorId: string]: {
      dose: string;
    };
  };
  notes: string;
}

export interface DailySheet {
  dateStr: string;
  rows: DailySheetRow[];
}

export interface TreatmentUnit {
  id: string;
  name: string;
  type: 'sand_filter' | 'gravel_filter' | 'clarifier' | 'clarifier_rect';
  status: 'active' | 'backwashing' | 'maintenance' | 'out_of_service';
  turbidityIn?: number | null;
  turbidityOut?: number | null;
  lossOfHead?: number | null;
  filtrationRate?: number | null;
  alumDose?: number | null;
  sludgeBlowdown?: boolean;
  lastMaintenance?: string;
  lastBackwashTime?: string | null;
  backwashCount?: number | null;
  notes?: string;
  order?: number;
  backwashStartTime?: string | null;
  backwashEndTime?: string | null;
  backwashStartTimestamp?: number | null;
  activeStartTimestamp?: number | null;
  backwashBlowerId?: string | null;
  backwashBlowerName?: string | null;
  backwashWashPumpId?: string | null;
  backwashWashPumpName?: string | null;
  backwashNotes?: string | null;
  backwashWaterVolume?: number | null;
  backwashFlowRate?: number | null;
  maintenanceNotes?: string | null;
  stopNotes?: string | null;
  clarifierFlow?: number | null;
  operatingHours?: number | null;
  sludgeSolidsPercent?: number | null;
  manualHourlySludgeRate?: number | null;
  calculatedSludgeDry?: number | null;
  calculatedSludgeWet?: number | null;
  clarifierShape?: 'rectangular' | 'circular';
  clarifierLength?: number | null;
  clarifierWidth?: number | null;
  clarifierDiameter?: number | null;
  clarifierDepth?: number | null;
  clarifierVolume?: number | null;
  purgeStartTime?: string | null;
  purgeEndTime?: string | null;
  purgeSludgeVolume?: number | null;
}

export interface MonthlyShift {
  yearMonth: string;
  days: {
    [day: string]: {
      morning: string;
      afternoon: string;
      night: string;
      note?: string;
    };
  };
  operators: string[];
  operators1?: string[];
  operators2?: string[];
  operators3?: string[];
}

export interface ChlorineCylinder {
  id: string;
  code: string;
  capacityKg: number;
  emptyWeightKg?: number | null;
  currentGasWeightKg: number;
  status: 'in_service' | 'full' | 'empty' | 'standby' | 'maintenance';
  leakCheckStatus?: 'safe' | 'checked' | 'warning' | 'leak';
  position?: string;
  lastRefillDate?: string;
  notes?: string;
  order?: number;
}

export interface AlumDosingPump {
  id: string;
  name: string;
  status: 'running' | 'stopped';
  currentStart: number | null;
  totalSeconds: number;
  doseLh?: number | null;
  strokePercent?: number | null;
  pressureBar?: number | null;
  order?: number;
}

export interface AlumLiftingPump {
  id: string;
  name: string;
  status: 'running' | 'stopped';
  currentStart: number | null;
  totalSeconds: number;
  flowM3h?: number | null;
  pressureBar?: number | null;
  amperage?: number | null;
  order?: number;
}

export interface AlumRawTank {
  id: string;
  name: string;
  capacityM3: number;
  currentVolumeM3: number;
  concentrationPercent?: number | null;
  status: 'active' | 'filling' | 'empty' | 'standby';
  notes?: string;
  order?: number;
}

export interface AlumSolutionTank {
  id: string;
  name: string;
  capacityLiters: number;
  currentLiters: number;
  concentrationPercent?: number | null;
  mixerStatus: 'running' | 'stopped';
  status: 'dosing' | 'preparing' | 'ready' | 'empty';
  notes?: string;
  order?: number;
}

export interface AlumEvent {
  id: string;
  unitId: string;
  unitName: string;
  unitCategory: 'dosing' | 'lifting' | 'raw_tank' | 'solution_tank';
  type: 'start' | 'stop' | 'refill' | 'mix_start' | 'mix_stop' | 'add' | 'delete' | 'update';
  timestamp: number;
  operator: string;
  note: string;
}

