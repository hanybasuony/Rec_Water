import { ActionPermissionKey, AppUser, TabPermissionKey, UserPermissions } from '../types';

export interface PermissionMetaItem<K extends string> {
  key: K;
  label: string;
  description: string;
  category: string;
  sensitive?: boolean;
}

export const TAB_PERMISSION_DEFINITIONS: PermissionMetaItem<TabPermissionKey>[] = [
  {
    key: 'report',
    label: 'التقرير اليومي',
    description: 'استعراض مؤشرات الأداء اليومية وملخص تشغيل المحطة',
    category: 'التقارير والمناوبات',
  },
  {
    key: 'admin_report',
    label: 'التقرير التحليلي الشامل',
    description: 'مقارنة الأداء والإحصائيات على مستوى جميع المحطات',
    category: 'التقارير والمناوبات',
    sensitive: true,
  },
  {
    key: 'shifts',
    label: 'جدول الورديات',
    description: 'الاطلاع على جدول توزيع المناوبين الشهري والورديات',
    category: 'التقارير والمناوبات',
  },
  {
    key: 'control',
    label: 'الطلمبات العكرة',
    description: 'متابعة وتشغيل الطلمبات العكرة ومأخذ النيل وجدول الـ ٢٤ ساعة',
    category: 'منظومات التشغيل والمحطة',
  },
  {
    key: 'filtered',
    label: 'الطلمبات المرشحة',
    description: 'إدارة وتشغيل الطلمبات المرشحة ومراقبة الضغوط والتصرفات',
    category: 'منظومات التشغيل والمحطة',
  },
  {
    key: 'wash',
    label: 'طلمبات الغسيل والبلاورات',
    description: 'إدارة طلمبات الغسيل العكسي وضواغط الهواء (البلاورات)',
    category: 'منظومات التشغيل والمحطة',
  },
  {
    key: 'booster',
    label: 'عنبر الكلور والبوستر',
    description: 'متابعة طلمبات البوستر وأجهزة حقن الكلور وأسطوانات الكلور',
    category: 'منظومات التشغيل والمحطة',
  },
  {
    key: 'alum',
    label: 'عنبر الشبة',
    description: 'إدارة طلمبات الحقن والرفع وخزانات الشبة الخام والمحلول',
    category: 'منظومات التشغيل والمحطة',
  },
  {
    key: 'treatment',
    label: 'الفلاتر والمروبات',
    description: 'مراقبة المرشحات والمروبات ودورات الغسيل العكسي وفقد الهيد',
    category: 'منظومات التشغيل والمحطة',
  },
  {
    key: 'logs',
    label: 'سجل النشاطات',
    description: 'مراجعة سجل العمليات والتعديلات وتسجيلات الدخول',
    category: 'الإدارة والنظام',
  },
  {
    key: 'users',
    label: 'إدارة المستخدمين',
    description: 'إنشاء وتعديل وحذف حسابات المستخدمين بالمحطات',
    category: 'الإدارة والنظام',
    sensitive: true,
  },
  {
    key: 'permissions',
    label: 'شاشة الصلاحيات',
    description: 'تخصيص والتحكم في صلاحيات الوصول والعمليات التفصيلية',
    category: 'الإدارة والنظام',
    sensitive: true,
  },
  {
    key: 'backup',
    label: 'النسخ الاحتياطي والاسترجاع',
    description: 'تصدير واستيراد النسخ الاحتياطية لبيانات المحطة والنظام',
    category: 'الإدارة والنظام',
    sensitive: true,
  },
];

export const ACTION_PERMISSION_DEFINITIONS: PermissionMetaItem<ActionPermissionKey>[] = [
  {
    key: 'togglePumps',
    label: 'تشغيل وإيقاف الطلمبات والمعدات',
    description: 'السماح ببدء أو إيقاف تشغيل الطلمبات العكرة والمرشحة والغسيل والكلور والشبة',
    category: 'التشغيل والتحكم بالمعدات',
  },
  {
    key: 'rotatePumps',
    label: 'تبديل وتناوب الطلمبات يدوياً',
    description: 'السماح بتنفيذ زر تبديل الطلمبة بالتناوب قبل الموعد التلقائي',
    category: 'التشغيل والتحكم بالمعدات',
  },
  {
    key: 'manageTreatmentUnits',
    label: 'إدارة المرشحات والمروبات والغسيل',
    description: 'تغيير حالة المرشح أو المروق وتشغيل الغسيل العكسي وإدخال قياسات العكارة والكلور',
    category: 'التشغيل والتحكم بالمعدات',
  },
  {
    key: 'editEquipmentSpecs',
    label: 'تعديل بيانات ومواصفات المعدات',
    description: 'تعديل الأسماء والتصرف والضغط والأمبير والجرعات ونقل الأقسام',
    category: 'التشغيل والتحكم بالمعدات',
  },
  {
    key: 'addDeleteEquipment',
    label: 'إضافة وحذف الطلمبات والوحدات',
    description: 'إضافة طلمبات أو أجهزة حقن أو وحدات معالجة جديدة أو حذفها نهائياً',
    category: 'التشغيل والتحكم بالمعدات',
    sensitive: true,
  },
  {
    key: 'editHourlySheets',
    label: 'تحرير جداول الـ ٢٤ ساعة',
    description: 'إدخال وتعديل قراءات التصرف والأمبير والفولت والملاحظات في الجداول اليومية',
    category: 'البيانات والجداول اليومية',
  },
  {
    key: 'manageShifts',
    label: 'تعديل وتوزيع جدول الورديات',
    description: 'إضافة وحذف أسماء المناوبين وتعيينهم في الورديات أو تصفير الجدول الشهري',
    category: 'البيانات والجداول اليومية',
  },
  {
    key: 'exportAndPrint',
    label: 'الطباعة وتصدير PDF و CSV',
    description: 'طباعة التقارير اليومية والشهرية وتصدير جداول البيانات بصيغ PDF و CSV',
    category: 'التقارير والتصدير',
  },
  {
    key: 'switchStations',
    label: 'التنقل بين المحطات',
    description: 'استعراض وفتح بيانات أكثر من محطة من قائمة المحطات العلوية',
    category: 'الإدارة والتحكم المتقدم',
    sensitive: true,
  },
  {
    key: 'editStationInfo',
    label: 'تعديل بيانات وإدارة المحطات',
    description: 'تعديل اسم المحطة ومديرها وإضافة أو حذف المحطات من النظام',
    category: 'الإدارة والتحكم المتقدم',
    sensitive: true,
  },
  {
    key: 'emergencyShutdown',
    label: 'إيقاف الطوارئ الشامل للمحطة',
    description: 'استخدام زر إيقاف المحطة بالكامل في حالات الطوارئ والصيانة',
    category: 'الإدارة والتحكم المتقدم',
    sensitive: true,
  },
  {
    key: 'deleteLogs',
    label: 'حذف سجلات الأحداث والنشاطات',
    description: 'حذف صفوف سجل الأحداث أو تفريغ سجل النشاطات بالكامل',
    category: 'الإدارة والتحكم المتقدم',
    sensitive: true,
  },
];

export const ADMIN_DEFAULT_PERMISSIONS: UserPermissions = {
  tabs: {
    report: true,
    admin_report: true,
    shifts: true,
    control: true,
    filtered: true,
    wash: true,
    booster: true,
    alum: true,
    treatment: true,
    users: true,
    permissions: true,
    logs: true,
    backup: true,
  },
  actions: {
    togglePumps: true,
    addDeleteEquipment: true,
    editEquipmentSpecs: true,
    editHourlySheets: true,
    rotatePumps: true,
    manageShifts: true,
    manageTreatmentUnits: true,
    exportAndPrint: true,
    emergencyShutdown: true,
    switchStations: true,
    editStationInfo: true,
    deleteLogs: true,
  },
};

export const OPERATOR_DEFAULT_PERMISSIONS: UserPermissions = {
  tabs: {
    report: true,
    admin_report: false,
    shifts: true,
    control: true,
    filtered: true,
    wash: true,
    booster: true,
    alum: true,
    treatment: true,
    users: false,
    permissions: false,
    logs: true,
    backup: false,
  },
  actions: {
    togglePumps: true,
    addDeleteEquipment: true,
    editEquipmentSpecs: true,
    editHourlySheets: true,
    rotatePumps: true,
    manageShifts: true,
    manageTreatmentUnits: true,
    exportAndPrint: true,
    emergencyShutdown: true,
    switchStations: false,
    editStationInfo: false,
    deleteLogs: false,
  },
};

export const PERMISSION_PRESETS: {
  id: string;
  label: string;
  description: string;
  permissions: UserPermissions;
}[] = [
  {
    id: 'operator_standard',
    label: 'مشغل وردية قياسي',
    description: 'صلاحيات التشغيل اليومي الكاملة للمحطة المعينة دون الإدارة العليا',
    permissions: OPERATOR_DEFAULT_PERMISSIONS,
  },
  {
    id: 'senior_supervisor',
    label: 'مشرف تشغيل متقدم',
    description: 'التشغيل الكامل + التقرير العام + التنقل بين المحطات + حذف السجلات',
    permissions: {
      tabs: {
        ...OPERATOR_DEFAULT_PERMISSIONS.tabs,
        admin_report: true,
        backup: true,
      },
      actions: {
        ...OPERATOR_DEFAULT_PERMISSIONS.actions,
        switchStations: true,
        deleteLogs: true,
      },
    },
  },
  {
    id: 'read_only_observer',
    label: 'مراقب (قراءة وطباعة فقط)',
    description: 'استعراض الشاشات والتقارير والطباعة دون تعديل أو تشغيل للمعدات',
    permissions: {
      tabs: {
        report: true,
        admin_report: false,
        shifts: true,
        control: true,
        filtered: true,
        wash: true,
        booster: true,
        alum: true,
        treatment: true,
        users: false,
        permissions: false,
        logs: true,
        backup: false,
      },
      actions: {
        togglePumps: false,
        addDeleteEquipment: false,
        editEquipmentSpecs: false,
        editHourlySheets: false,
        rotatePumps: false,
        manageShifts: false,
        manageTreatmentUnits: false,
        exportAndPrint: true,
        emergencyShutdown: false,
        switchStations: false,
        editStationInfo: false,
        deleteLogs: false,
      },
    },
  },
  {
    id: 'full_access',
    label: 'صلاحيات كاملة شاملة',
    description: 'تفعيل جميع الشاشات وكافة الصلاحيات التشغيلية والإدارية',
    permissions: ADMIN_DEFAULT_PERMISSIONS,
  },
];

export function resolveUserPermissions(user: AppUser | null | undefined): UserPermissions {
  if (!user) {
    return {
      tabs: { ...OPERATOR_DEFAULT_PERMISSIONS.tabs },
      actions: { ...OPERATOR_DEFAULT_PERMISSIONS.actions },
    };
  }

  const base = user.role === 'admin' ? ADMIN_DEFAULT_PERMISSIONS : OPERATOR_DEFAULT_PERMISSIONS;
  const resolved: UserPermissions = {
    tabs: {
      ...base.tabs,
      ...(user.permissions?.tabs || {}),
    },
    actions: {
      ...base.actions,
      ...(user.permissions?.actions || {}),
    },
  };

  // Safety lock: default-admin always retains core administration & permissions access
  if (user.id === 'default-admin') {
    resolved.tabs.users = true;
    resolved.tabs.permissions = true;
    resolved.tabs.report = true;
    resolved.actions.switchStations = true;
  }

  return resolved;
}

export function countEnabledPermissions(perms: UserPermissions): {
  tabsEnabled: number;
  tabsTotal: number;
  actionsEnabled: number;
  actionsTotal: number;
} {
  const tabKeys = TAB_PERMISSION_DEFINITIONS.map(t => t.key);
  const actionKeys = ACTION_PERMISSION_DEFINITIONS.map(a => a.key);
  const tabsEnabled = tabKeys.filter(k => perms.tabs[k]).length;
  const actionsEnabled = actionKeys.filter(k => perms.actions[k]).length;
  return {
    tabsEnabled,
    tabsTotal: tabKeys.length,
    actionsEnabled,
    actionsTotal: actionKeys.length,
  };
}
