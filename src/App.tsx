import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Car,
  Route,
  Wallet,
  Settings,
  RefreshCw,
  LogOut,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Ban,
  FileText,
  Search,
  Star,
  AlertTriangle,
  X,
  ExternalLink,
} from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './lib/supabase';

interface DriverRow {
  profile_id: string;
  car_tier: 'economy' | 'comfort';
  car_make: string;
  car_model: string;
  car_year: number;
  car_color: string;
  plate_number: string;
  approval_status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejection_reason: string | null;
  is_online: boolean;
  wallet_balance: number;
  credit_limit: number | null;
  commission_override: number | null;
  suspended_until?: string | null;
  auto_suspend_reason?: string | null;
  national_id_image: string | null;
  license_image: string | null;
  car_license_image: string | null;
  criminal_record_image: string | null;
  created_at: string;
  profiles: { full_name: string; phone: string; rating_avg: number } | null;
}

interface RideRow {
  id: string;
  fare_price: number;
  commission_percent_snapshot: number;
  commission_amount: number;
  status: string;
  driver_rating: number | null;
  rating_comment: string | null;
  cancel_reason: string | null;
  pickup_address?: string | null;
  dropoff_address?: string | null;
  pickup_lat?: number;
  pickup_lng?: number;
  dropoff_lat?: number;
  dropoff_lng?: number;
  created_at: string;
  completed_at: string | null;
  rider: { full_name: string; phone: string } | null;
  driver: {
    car_tier: 'economy' | 'comfort';
    car_make: string;
    car_model: string;
    plate_number: string;
    profiles: { full_name: string } | null;
  } | null;
  ride_requests: {
    pickup_address: string;
    dropoff_address: string;
    distance_m: number;
  } | null;
}

interface ActiveRequestRow {
  id: string;
  pickup_address: string;
  dropoff_address: string;
  car_tier: 'economy' | 'comfort';
  fare_price: number;
  distance_m: number;
  status: string;
  created_at: string;
}

interface WalletTxRow {
  id: string;
  driver_id: string;
  type: string;
  amount: number;
  balance_after: number;
  note: string | null;
  created_at: string;
}

interface AuditLogRow {
  id: number;
  action: string;
  entity: string;
  entity_id: string;
  new_value: Record<string, unknown> | null;
  created_at: string;
}

interface TierPricing {
  base: number;
  per_km: number;
  per_min: number;
  min_fare: number;
}

type TabId = 'overview' | 'drivers' | 'rides' | 'ledger' | 'settings';

const APPROVAL_LABELS: Record<DriverRow['approval_status'], { text: string; tone: string }> = {
  pending: { text: 'قيد المراجعة', tone: 'text-amber-700' },
  approved: { text: 'معتمد', tone: 'text-emerald-700' },
  rejected: { text: 'مرفوض', tone: 'text-red-700' },
  suspended: { text: 'موقوف', tone: 'text-slate-600' },
};

const RIDE_STATUS_LABELS: Record<string, { text: string; tone: string }> = {
  driver_arriving: { text: 'في الطريق للراكب', tone: 'text-amber-700' },
  arrived: { text: 'وصل لنقطة الركوب', tone: 'text-amber-700' },
  in_progress: { text: 'رحلة جارية', tone: 'text-[#162542] font-bold' },
  completed: { text: 'مكتملة', tone: 'text-emerald-700' },
  cancelled_by_rider: { text: 'ملغاة من الراكب', tone: 'text-red-700' },
  cancelled_by_driver: { text: 'ملغاة من الكابتن', tone: 'text-red-700' },
  cancelled_by_admin: { text: 'ملغاة من الإدارة', tone: 'text-red-700' },
};

const TX_TYPE_LABELS: Record<string, string> = {
  topup: 'شحن رصيد',
  commission: 'خصم عمولة',
  adjustment: 'تسوية إدارية',
  bonus: 'مكافأة',
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<TabId>('overview');
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [rides, setRides] = useState<RideRow[]>([]);
  const [searchingRequests, setSearchingRequests] = useState<ActiveRequestRow[]>([]);
  const [walletTxs, setWalletTxs] = useState<WalletTxRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const [driverFilter, setDriverFilter] = useState<'all' | 'pending' | 'approved' | 'blocked'>('all');
  const [driverQuery, setDriverQuery] = useState('');
  const [rideFilter, setRideFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');
  const [rideQuery, setRideQuery] = useState('');
  const [ledgerMode, setLedgerMode] = useState<'wallet' | 'audit'>('wallet');

  const [commissionPct, setCommissionPct] = useState(12);
  const [creditLimit, setCreditLimit] = useState(100);
  const [economyPricing, setEconomyPricing] = useState<TierPricing>({ base: 12, per_km: 6.5, per_min: 0.75, min_fare: 25 });
  const [comfortPricing, setComfortPricing] = useState<TierPricing>({ base: 18, per_km: 8.5, per_min: 1.0, min_fare: 35 });
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('التطبيق تحت الصيانة الدورية حالياً');
  const [maxCancelRatePct, setMaxCancelRatePct] = useState(25);
  const [minRidesForCancelCheck, setMinRidesForCancelCheck] = useState(5);
  const [autoSuspendHours, setAutoSuspendHours] = useState(24);
  const [minRatingThreshold, setMinRatingThreshold] = useState(3.5);
  const [supportPhone, setSupportPhone] = useState('01000000000');
  const [supportWhatsapp, setSupportWhatsapp] = useState('201000000000');

  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [topupAmounts, setTopupAmounts] = useState<Record<string, number>>({});
  const [topupNotes, setTopupNotes] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);

  const [inspectDriver, setInspectDriver] = useState<DriverRow | null>(null);
  const [docUrls, setDocUrls] = useState<Record<string, string | null>>({});
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [customCreditInput, setCustomCreditInput] = useState<string>('');
  const [customCommInput, setCustomCommInput] = useState<string>('');

  const loadAll = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const [drvRes, rideRes, reqRes, txRes, auditRes, cfgRes] = await Promise.all([
        supabase
          .from('drivers')
          .select(
            'profile_id, car_tier, car_make, car_model, car_year, car_color, plate_number, approval_status, rejection_reason, is_online, wallet_balance, credit_limit, commission_override, suspended_until, auto_suspend_reason, national_id_image, license_image, car_license_image, criminal_record_image, created_at, profiles(full_name, phone, rating_avg)'
          )
          .order('created_at', { ascending: false }),
        supabase
          .from('rides')
          .select(
            'id, fare_price, commission_percent_snapshot, commission_amount, status, driver_rating, rating_comment, cancel_reason, pickup_address, dropoff_address, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, created_at, completed_at, rider:profiles(full_name, phone), driver:drivers(car_tier, car_make, car_model, plate_number, profiles(full_name)), ride_requests(pickup_address, dropoff_address, distance_m)'
          )
          .order('created_at', { ascending: false })
          .limit(80),
        supabase
          .from('ride_requests')
          .select('id, pickup_address, dropoff_address, car_tier, fare_price, distance_m, status, created_at')
          .eq('status', 'searching')
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('wallet_transactions')
          .select('id, driver_id, type, amount, balance_after, note, created_at')
          .order('created_at', { ascending: false })
          .limit(80),
        supabase
          .from('audit_log')
          .select('id, action, entity, entity_id, new_value, created_at')
          .order('created_at', { ascending: false })
          .limit(60),
        supabase.from('app_config').select('key, value'),
      ]);

      if (drvRes.data) {
        setDrivers(drvRes.data as unknown as DriverRow[]);
      } else if (drvRes.error) {
        const fallbackDrivers = await supabase
          .from('drivers')
          .select(
            'profile_id, car_tier, car_make, car_model, car_year, car_color, plate_number, approval_status, rejection_reason, is_online, wallet_balance, credit_limit, commission_override, national_id_image, license_image, car_license_image, criminal_record_image, created_at, profiles(full_name, phone, rating_avg)'
          )
          .order('created_at', { ascending: false });
        if (fallbackDrivers.data) {
          setDrivers(fallbackDrivers.data as unknown as DriverRow[]);
        }
      }
      if (rideRes.data) {
        setRides(rideRes.data as unknown as RideRow[]);
      } else if (rideRes.error) {
        const fallbackRides = await supabase
          .from('rides')
          .select(
            'id, fare_price, commission_percent_snapshot, commission_amount, status, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, created_at, completed_at'
          )
          .order('created_at', { ascending: false })
          .limit(80);
        if (fallbackRides.data) {
          setRides(fallbackRides.data as unknown as RideRow[]);
        } else if (fallbackRides.error) {
          setStatusMessage({
            text: `تعذر جلب سجل الرحلات: ${fallbackRides.error.message}`,
            isError: true,
          });
        }
      }
      if (reqRes.data) setSearchingRequests(reqRes.data as ActiveRequestRow[]);
      if (txRes.data) setWalletTxs(txRes.data as WalletTxRow[]);
      if (auditRes.data) setAuditLogs(auditRes.data as AuditLogRow[]);
      if (cfgRes.data) {
        const map = Object.fromEntries(cfgRes.data.map((r) => [r.key, r.value]));
        setCommissionPct(Number(map.commission_percent?.percent ?? 12));
        setCreditLimit(Number(map.default_credit_limit?.amount ?? 100));
        if (map.pricing_rules?.economy) {
          setEconomyPricing({
            base: Number(map.pricing_rules.economy.base ?? 12),
            per_km: Number(map.pricing_rules.economy.per_km ?? 6.5),
            per_min: Number(map.pricing_rules.economy.per_min ?? 0.75),
            min_fare: Number(map.pricing_rules.economy.min_fare ?? 25),
          });
        }
        if (map.pricing_rules?.comfort) {
          setComfortPricing({
            base: Number(map.pricing_rules.comfort.base ?? 18),
            per_km: Number(map.pricing_rules.comfort.per_km ?? 8.5),
            per_min: Number(map.pricing_rules.comfort.per_min ?? 1.0),
            min_fare: Number(map.pricing_rules.comfort.min_fare ?? 35),
          });
        }
        if (map.maintenance_mode) {
          setMaintenanceEnabled(Boolean(map.maintenance_mode.enabled));
          setMaintenanceMessage(String(map.maintenance_mode.message_ar ?? 'التطبيق تحت الصيانة الدورية حالياً'));
        }
        if (map.driver_policies) {
          setMaxCancelRatePct(Number(map.driver_policies.max_cancellation_rate_pct ?? 25));
          setMinRidesForCancelCheck(Number(map.driver_policies.min_rides_for_cancel_check ?? 5));
          setAutoSuspendHours(Number(map.driver_policies.auto_suspend_hours ?? 24));
          setMinRatingThreshold(Number(map.driver_policies.min_rating_threshold ?? 3.5));
        }
        if (map.support_contact) {
          setSupportPhone(String(map.support_contact.phone ?? '01000000000'));
          setSupportWhatsapp(String(map.support_contact.whatsapp ?? '201000000000'));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const verifyAdminRole = useCallback(
    async (nextSession: Session | null) => {
      setSession(nextSession);
      if (!nextSession || !supabase) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }
      const { data } = await supabase
        .from('admin_roles')
        .select('role')
        .eq('profile_id', nextSession.user.id)
        .maybeSingle();

      const allowed = Boolean(data);
      setIsAdmin(allowed);
      setAuthReady(true);
      if (allowed) {
        void loadAll();
      }
    },
    [loadAll]
  );

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    void supabase.auth.getSession().then(({ data }) => verifyAdminRole(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, nextSession) => {
      void verifyAdminRole(nextSession);
    });
    return () => sub.subscription.unsubscribe();
  }, [verifyAdminRole]);

  useEffect(() => {
    if (!supabase || !isAdmin) return;
    const channel = supabase
      .channel('admin-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => {
        void loadAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_requests' }, () => {
        void loadAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drivers' }, () => {
        void loadAll();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isAdmin, loadAll]);

  async function handleSignIn(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setAuthError(error.message);
    }
  }

  async function openDriverInspector(drv: DriverRow) {
    setInspectDriver(drv);
    setCustomCreditInput(drv.credit_limit !== null ? String(drv.credit_limit) : '');
    setCustomCommInput(drv.commission_override !== null ? String(drv.commission_override) : '');
    setDocUrls({});
    if (!supabase) return;

    setLoadingDocs(true);
    try {
      const entries: Array<[string, string | null]> = [
        ['البطاقة الشخصية', drv.national_id_image],
        ['رخصة القيادة', drv.license_image],
        ['رخصة السيارة', drv.car_license_image],
        ['الفيش الجنائي', drv.criminal_record_image],
      ];
      const resolved: Record<string, string | null> = {};
      await Promise.all(
        entries.map(async ([label, path]) => {
          if (!path) {
            resolved[label] = null;
            return;
          }
          const { data } = await supabase.storage.from('driver-documents').createSignedUrl(path, 600);
          resolved[label] = data?.signedUrl ?? null;
        })
      );
      setDocUrls(resolved);
    } finally {
      setLoadingDocs(false);
    }
  }

  async function saveDriverOverrides() {
    if (!supabase || !inspectDriver) return;
    const parsedCredit = customCreditInput.trim() === '' ? null : Number(customCreditInput);
    const parsedComm = customCommInput.trim() === '' ? null : Number(customCommInput);
    const { error } = await supabase
      .from('drivers')
      .update({ credit_limit: parsedCredit, commission_override: parsedComm })
      .eq('profile_id', inspectDriver.profile_id);

    setStatusMessage(
      error
        ? { text: error.message, isError: true }
        : { text: `تم تحديث الحدود المخصصة للكابتن ${inspectDriver.profiles?.full_name ?? ''}.` }
    );
    setInspectDriver(null);
    await loadAll();
  }

  async function updateApproval(driverId: string, approval_status: 'approved' | 'rejected' | 'suspended') {
    if (!supabase) return;
    const reason = rejectReasons[driverId]?.trim() ?? '';
    if (approval_status === 'rejected' && !reason) {
      setStatusMessage({ text: 'برجاء كتابة سبب الرفض ليظهر للكابتن.', isError: true });
      return;
    }
    const { error } = await supabase
      .from('drivers')
      .update({
        approval_status,
        rejection_reason: approval_status === 'rejected' ? reason : null,
        is_online: approval_status === 'approved' ? undefined : false,
      })
      .eq('profile_id', driverId);

    setStatusMessage(
      error ? { text: error.message, isError: true } : { text: 'تم تحديث حالة الكابتن بنجاح.' }
    );
    await loadAll();
  }

  async function adjustWallet(driverId: string) {
    if (!supabase) return;
    const amount = topupAmounts[driverId] ?? 100;
    if (!amount || amount === 0) {
      setStatusMessage({ text: 'أدخل مبلغاً صحيحاً غير صفري.', isError: true });
      return;
    }
    const note = topupNotes[driverId]?.trim() || 'شحن / تسوية رصيد من لوحة إدارة Moshwar';
    const { error } = await supabase.rpc('admin_adjust_wallet', {
      p_driver_id: driverId,
      p_type: amount >= 0 ? 'topup' : 'adjustment',
      p_amount: amount,
      p_note: note,
    });
    setStatusMessage(
      error
        ? { text: error.message, isError: true }
        : { text: `تم تعديل المحفظة بمبلغ ${amount} ج.م بنجاح.` }
    );
    await loadAll();
  }

  async function cancelRideAdmin(rideId: string) {
    if (!supabase) return;
    const { error } = await supabase.rpc('cancel_ride', {
      p_ride_id: rideId,
      p_reason: 'إلغاء إداري من مركز التحكم',
    });
    setStatusMessage(
      error ? { text: error.message, isError: true } : { text: 'تم إلغاء الرحلة إدارياً.' }
    );
    await loadAll();
  }

  async function clearTempSuspension(driverId: string) {
    if (!supabase) return;
    const { error } = await supabase
      .from('drivers')
      .update({ suspended_until: null, auto_suspend_reason: null })
      .eq('profile_id', driverId);

    setStatusMessage(
      error
        ? { text: error.message, isError: true }
        : { text: 'تم فك الحظر المؤقت عن الكابتن بنجاح ويمكنه العمل الآن.' }
    );
    await loadAll();
  }

  async function saveConfig() {
    if (!supabase) return;
    const { error } = await supabase.from('app_config').upsert([
      { key: 'commission_percent', value: { percent: commissionPct } },
      { key: 'default_credit_limit', value: { amount: creditLimit } },
      { key: 'pricing_rules', value: { economy: economyPricing, comfort: comfortPricing } },
      { key: 'maintenance_mode', value: { enabled: maintenanceEnabled, message_ar: maintenanceMessage } },
      {
        key: 'driver_policies',
        value: {
          max_cancellation_rate_pct: Math.max(5, Math.min(90, Number(maxCancelRatePct) || 25)),
          min_rides_for_cancel_check: Math.max(1, Number(minRidesForCancelCheck) || 5),
          auto_suspend_hours: Math.max(1, Number(autoSuspendHours) || 24),
          min_rating_threshold: Math.max(1, Math.min(5, Number(minRatingThreshold) || 3.5)),
        },
      },
      {
        key: 'support_contact',
        value: {
          phone: supportPhone.trim() || '01000000000',
          whatsapp: supportWhatsapp.trim() || '201000000000',
        },
      },
    ]);
    setStatusMessage(
      error ? { text: error.message, isError: true } : { text: 'تم حفظ إعدادات التشغيل والتسعير وسياسات الحظر بنجاح.' }
    );
    await loadAll();
  }

  const kpis = useMemo(() => {
    const onlineCount = drivers.filter((d) => d.is_online && d.approval_status === 'approved').length;
    const pendingCount = drivers.filter((d) => d.approval_status === 'pending').length;
    const completedRides = rides.filter((r) => r.status === 'completed');
    const activeRides = rides.filter((r) => ['driver_arriving', 'arrived', 'in_progress'].includes(r.status));
    const totalRevenue = completedRides.reduce((acc, r) => acc + Number(r.fare_price), 0);
    const totalCommissions = completedRides.reduce((acc, r) => acc + Number(r.commission_amount), 0);
    return { onlineCount, pendingCount, completedCount: completedRides.length, activeCount: activeRides.length, totalRevenue, totalCommissions };
  }, [drivers, rides]);

  function isTempSuspended(d: DriverRow): boolean {
    if (!d.suspended_until) return false;
    const ms = new Date(d.suspended_until).getTime();
    return Number.isFinite(ms) && ms > Date.now();
  }

  const filteredDrivers = useMemo(() => {
    const q = driverQuery.trim().toLowerCase();
    return drivers.filter((d) => {
      const tempBlocked = Boolean(d.suspended_until && new Date(d.suspended_until).getTime() > Date.now());
      if (driverFilter === 'pending' && d.approval_status !== 'pending') return false;
      if (driverFilter === 'approved' && d.approval_status !== 'approved') return false;
      if (driverFilter === 'blocked' && !['rejected', 'suspended'].includes(d.approval_status) && !tempBlocked)
        return false;
      if (!q) return true;
      const hay = `${d.profiles?.full_name ?? ''} ${d.profiles?.phone ?? ''} ${d.car_make} ${d.car_model} ${d.plate_number}`.toLowerCase();
      return hay.includes(q);
    });
  }, [drivers, driverFilter, driverQuery]);

  const filteredRides = useMemo(() => {
    const q = rideQuery.trim().toLowerCase();
    return rides.filter((r) => {
      const isActive = ['driver_arriving', 'arrived', 'in_progress'].includes(r.status);
      if (rideFilter === 'active' && !isActive) return false;
      if (rideFilter === 'completed' && r.status !== 'completed') return false;
      if (rideFilter === 'cancelled' && !r.status.startsWith('cancelled')) return false;
      if (!q) return true;
      const hay = `${r.id} ${r.rider?.full_name ?? ''} ${r.driver?.profiles?.full_name ?? ''} ${r.pickup_address ?? r.ride_requests?.pickup_address ?? ''} ${r.dropoff_address ?? r.ride_requests?.dropoff_address ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rides, rideFilter, rideQuery]);

  if (!isSupabaseConfigured || !supabase) {
    return (
      <div className="min-h-screen bg-[#162542] flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white rounded-2xl p-6 text-[#162542] border border-slate-200 space-y-4">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="Moshwar" className="w-12 h-12 rounded-xl border border-[#F7C137]" />
            <div>
              <h1 className="text-lg font-bold">Moshwar · إعداد ملف .env مطلوب</h1>
              <p className="text-xs text-slate-500">لوحة الإدارة والتحكم</p>
            </div>
          </div>
          <p className="text-sm text-slate-700 leading-7">
            لم يتم العثور على <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">VITE_SUPABASE_URL</code> و{' '}
            <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">VITE_SUPABASE_ANON_KEY</code> في ملف{' '}
            <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">.env</code>.
          </p>
        </div>
      </div>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#162542] text-white flex items-center justify-center text-sm">
        جاري التحقق من جلسة الإدارة...
      </div>
    );
  }

  if (!session || !isAdmin) {
    return (
      <div className="min-h-screen bg-[#162542] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white rounded-2xl p-6 text-[#162542] border border-slate-200 space-y-5">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="Moshwar" className="w-12 h-12 rounded-xl border border-[#F7C137]" />
            <div>
              <h1 className="text-lg font-bold">Moshwar · دخول لوحة الإدارة</h1>
              <p className="text-xs text-slate-500">العاشر من رمضان · سيارات فقط</p>
            </div>
          </div>

          {session && !isAdmin ? (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-6">
                الحساب الحالي ({session.user.email ?? session.user.id}) غير مضاف في جدول{' '}
                <code className="font-mono">admin_roles</code> في Supabase.
              </div>
              <button
                type="button"
                onClick={() => void supabase.auth.signOut()}
                className="w-full py-2.5 bg-[#162542] text-[#F7C137] rounded-lg font-bold text-sm"
              >
                تسجيل الخروج
              </button>
            </div>
          ) : (
            <form onSubmit={handleSignIn} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">البريد الإلكتروني للإدارة</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@moshwar.app"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">كلمة المرور</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              {authError && <div className="text-xs text-red-600">{authError}</div>}
              <button
                type="submit"
                className="w-full py-2.5 bg-[#162542] text-[#F7C137] rounded-lg font-bold text-sm inline-flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>دخول مركز التحكم</span>
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'نظرة عامة', icon: LayoutDashboard },
    { id: 'drivers', label: 'الكباتن والمحافظ', icon: Car },
    { id: 'rides', label: 'سجل الرحلات', icon: Route },
    { id: 'ledger', label: 'دفتر المحافظ', icon: Wallet },
    { id: 'settings', label: 'التسعير والإعدادات', icon: Settings },
  ];

  const currentTitle = navItems.find((n) => n.id === tab)?.label ?? 'لوحة التحكم';

  return (
    <div className="min-h-screen bg-slate-50 text-[#162542] flex flex-col lg:flex-row">
      {/* Right Enterprise Sidebar */}
      <aside className="w-full lg:w-64 bg-[#162542] text-white shrink-0 flex flex-col border-l border-[#0F1B33]">
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <img src="/logo.png" alt="Moshwar" className="w-10 h-10 rounded-xl object-cover border border-[#F7C137]/50" />
          <div className="min-w-0">
            <div className="text-base font-bold whitespace-nowrap">Moshwar</div>
            <div className="text-[11px] text-[#F7C137] whitespace-nowrap">مركز العمليات · سيارات فقط</div>
          </div>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#F7C137] text-[#162542] font-bold'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto p-4 border-t border-white/10 hidden lg:block text-xs text-slate-300 space-y-1">
          <div className="truncate">{session.user.email}</div>
          <div className="text-[11px] text-slate-400">نسبة العمولة الحالية: {commissionPct}%</div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2 text-sm text-slate-500 whitespace-nowrap">
            <span>Moshwar الإدارة</span>
            <span>/</span>
            <span className="font-bold text-[#162542]">{currentTitle}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#162542] text-[#F7C137] rounded-lg text-xs font-bold hover:bg-[#0F1B33] whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث البيانات</span>
            </button>
            <button
              type="button"
              onClick={() => void supabase.auth.signOut()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 text-slate-700 rounded-lg text-xs hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </header>

        <main className="p-6 space-y-6 max-w-7xl w-full mx-auto">
          {maintenanceEnabled && (
            <div className="px-4 py-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>وضع الصيانة مفعّل حالياً: {maintenanceMessage}</span>
            </div>
          )}

          {statusMessage && (
            <div
              className={`px-4 py-3 rounded-xl text-sm flex items-center justify-between border ${
                statusMessage.isError
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>{statusMessage.text}</span>
              <button type="button" onClick={() => setStatusMessage(null)} className="text-xs underline">
                إغلاق
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">إجمالي الكباتن · المتصلون</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1.5">
                {drivers.length} <span className="text-sm font-normal text-emerald-700">/ {kpis.onlineCount} متصل</span>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">طلبات اعتماد معلقة</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1.5 text-amber-700">{kpis.pendingCount}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">الرحلات (نشطة / مكتملة)</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1.5">
                {kpis.activeCount} <span className="text-sm font-normal text-slate-500">/ {kpis.completedCount}</span>
              </div>
            </div>
            <div className="bg-[#162542] text-white rounded-xl p-4">
              <div className="text-xs text-slate-300">عمولات مكتملة · إجمالي الأجرة</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1.5 text-[#F7C137]">
                {kpis.totalCommissions.toFixed(0)} ج.م
              </div>
              <div className="text-[11px] text-slate-300 font-mono tabular-nums mt-0.5">
                من إجمالي {kpis.totalRevenue.toFixed(0)} ج.م
              </div>
            </div>
          </div>

          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-bold">طلبات البحث الحالية ({searchingRequests.length})</h2>
                  <span className="text-xs text-slate-500">مراقبة حية</span>
                </div>
                {searchingRequests.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">لا توجد طلبات بحث جارية الآن.</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {searchingRequests.map((req) => (
                      <div key={req.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-[#162542] truncate">
                            {req.pickup_address} ← {req.dropoff_address}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {req.car_tier === 'comfort' ? 'كومفورت' : 'إقتصادي'} · {(req.distance_m / 1000).toFixed(1)} كم
                          </div>
                        </div>
                        <div className="font-mono tabular-nums font-bold text-[#162542] shrink-0">
                          {req.fare_price} ج.م
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-bold">كباتن بانتظار المراجعة ({kpis.pendingCount})</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setDriverFilter('pending');
                      setTab('drivers');
                    }}
                    className="text-xs text-[#162542] underline"
                  >
                    عرض الكل
                  </button>
                </div>
                {drivers.filter((d) => d.approval_status === 'pending').length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">جميع طلبات الكباتن تمت مراجعتها.</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {drivers
                      .filter((d) => d.approval_status === 'pending')
                      .map((d) => (
                        <div key={d.profile_id} className="p-4 flex items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold">{d.profiles?.full_name ?? 'كابتن'}</div>
                            <div className="text-slate-500 mt-0.5">
                              {d.car_make} {d.car_model} ({d.car_year}) · {d.plate_number}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void openDriverInspector(d)}
                            className="px-3 py-1.5 bg-[#162542] text-[#F7C137] rounded-lg font-bold whitespace-nowrap"
                          >
                            فحص المستندات
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'drivers' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  {(
                    [
                      ['all', 'الكل'],
                      ['pending', 'قيد المراجعة'],
                      ['approved', 'معتمدون'],
                      ['blocked', 'موقوف / مرفوض'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDriverFilter(id)}
                      className={`px-3 py-1.5 rounded-md whitespace-nowrap transition-colors ${
                        driverFilter === id ? 'bg-white text-[#162542] font-bold shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={driverQuery}
                    onChange={(e) => setDriverQuery(e.target.value)}
                    placeholder="ابحث بالاسم، الهاتف، أو اللوحة..."
                    className="w-full border border-slate-300 rounded-lg pr-8 pl-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="p-3">الكابتن</th>
                      <th className="p-3">السيارة والفئة</th>
                      <th className="p-3">الحالة</th>
                      <th className="p-3">المحفظة</th>
                      <th className="p-3">شحن / تسوية</th>
                      <th className="p-3">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDrivers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-xs text-slate-500">
                          لا توجد نتائج مطابقة للبحث الحالي.
                        </td>
                      </tr>
                    ) : (
                      filteredDrivers.map((d) => {
                        const badge = APPROVAL_LABELS[d.approval_status];
                        return (
                          <tr key={d.profile_id} className="hover:bg-slate-50/70">
                            <td className="p-3">
                              <div className="font-bold text-[#162542]">{d.profiles?.full_name ?? '—'}</div>
                              <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                                {d.profiles?.phone ?? '—'} · ★ {Number(d.profiles?.rating_avg ?? 5).toFixed(1)}
                              </div>
                            </td>
                            <td className="p-3 text-xs">
                              <div className="font-semibold">
                                {d.car_tier === 'comfort' ? 'كومفورت' : 'إقتصادي'} · {d.car_make} {d.car_model} ({d.car_year})
                              </div>
                              <div className="text-slate-500 mt-0.5">
                                {d.car_color} · لوحة: {d.plate_number}
                              </div>
                            </td>
                            <td className="p-3 text-xs">
                              <div className={`font-bold ${badge.tone}`}>{badge.text}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {d.is_online ? 'متصل الآن' : 'غير متصل'}
                              </div>
                              {isTempSuspended(d) && d.suspended_until && (
                                <div className="mt-1 p-1.5 rounded bg-red-50 border border-red-200 text-[11px] text-red-700 leading-tight">
                                  <div className="font-bold">
                                    حظر مؤقت حتى {new Date(d.suspended_until).toLocaleString('ar-EG')}
                                  </div>
                                  {d.auto_suspend_reason && <div className="mt-0.5">{d.auto_suspend_reason}</div>}
                                </div>
                              )}
                            </td>
                            <td className="p-3 font-mono tabular-nums text-xs">
                              <div className={`font-bold ${d.wallet_balance < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                                {d.wallet_balance.toFixed(2)} ج.م
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                حد سالب: {d.credit_limit ?? creditLimit} · عمولة: {d.commission_override ?? commissionPct}%
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  value={topupAmounts[d.profile_id] ?? 100}
                                  onChange={(e) =>
                                    setTopupAmounts({ ...topupAmounts, [d.profile_id]: Number(e.target.value) })
                                  }
                                  className="w-20 border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                                />
                                <input
                                  type="text"
                                  placeholder="ملاحظة"
                                  value={topupNotes[d.profile_id] ?? ''}
                                  onChange={(e) => setTopupNotes({ ...topupNotes, [d.profile_id]: e.target.value })}
                                  className="w-24 border border-slate-300 rounded px-2 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => void adjustWallet(d.profile_id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#F7C137] text-[#162542] rounded text-xs font-bold whitespace-nowrap"
                                >
                                  <Wallet className="w-3 h-3" />
                                  <span>تنفيذ</span>
                                </button>
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void openDriverInspector(d)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 text-[#162542] rounded text-xs font-semibold hover:bg-slate-100 whitespace-nowrap"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>المستندات</span>
                                </button>
                                {d.approval_status !== 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => void updateApproval(d.profile_id, 'approved')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#162542] text-[#F7C137] rounded text-xs font-semibold whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>اعتماد</span>
                                  </button>
                                )}
                                {d.approval_status === 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => void updateApproval(d.profile_id, 'suspended')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-amber-300 text-amber-800 rounded text-xs whitespace-nowrap"
                                  >
                                    <Ban className="w-3 h-3" />
                                    <span>إيقاف</span>
                                  </button>
                                )}
                                {isTempSuspended(d) && (
                                  <button
                                    type="button"
                                    onClick={() => void clearTempSuspension(d.profile_id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded text-xs font-semibold whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>فك الحظر المؤقت</span>
                                  </button>
                                )}
                                <input
                                  type="text"
                                  placeholder="سبب الرفض"
                                  value={rejectReasons[d.profile_id] ?? ''}
                                  onChange={(e) =>
                                    setRejectReasons({ ...rejectReasons, [d.profile_id]: e.target.value })
                                  }
                                  className="w-24 border border-slate-300 rounded px-2 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => void updateApproval(d.profile_id, 'rejected')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 text-white rounded text-xs whitespace-nowrap"
                                >
                                  <XCircle className="w-3 h-3" />
                                  <span>رفض</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === 'rides' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  {(
                    [
                      ['all', 'الكل'],
                      ['active', 'نشطة'],
                      ['completed', 'مكتملة'],
                      ['cancelled', 'ملغاة'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRideFilter(id)}
                      className={`px-3 py-1.5 rounded-md whitespace-nowrap transition-colors ${
                        rideFilter === id ? 'bg-white text-[#162542] font-bold shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={rideQuery}
                    onChange={(e) => setRideQuery(e.target.value)}
                    placeholder="ابحث بالمسار، الراكب، الكابتن..."
                    className="w-full border border-slate-300 rounded-lg pr-8 pl-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="p-3">المسار والتوقيت</th>
                      <th className="p-3">الراكب والكابتن</th>
                      <th className="p-3">الأجرة والعمولة</th>
                      <th className="p-3">التقييم</th>
                      <th className="p-3">الحالة والإجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRides.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-xs text-slate-500">
                          لا توجد رحلات مطابقة للفلتر الحالي.
                        </td>
                      </tr>
                    ) : (
                      filteredRides.map((r) => {
                        const st = RIDE_STATUS_LABELS[r.status] ?? { text: r.status, tone: 'text-slate-700' };
                        const isActive = ['driver_arriving', 'arrived', 'in_progress'].includes(r.status);
                        const pickupText = r.pickup_address ?? r.ride_requests?.pickup_address ?? 'نقطة الركوب';
                        const dropoffText = r.dropoff_address ?? r.ride_requests?.dropoff_address ?? 'الوجهة';
                        const hasCoords =
                          typeof r.pickup_lat === 'number' &&
                          typeof r.pickup_lng === 'number' &&
                          typeof r.dropoff_lat === 'number' &&
                          typeof r.dropoff_lng === 'number';
                        const gmapsUrl = hasCoords
                          ? `https://www.google.com/maps/dir/?api=1&origin=${r.pickup_lat},${r.pickup_lng}&destination=${r.dropoff_lat},${r.dropoff_lng}&travelmode=driving`
                          : null;
                        return (
                          <tr key={r.id} className="hover:bg-slate-50/70">
                            <td className="p-3 text-xs">
                              <div className="font-bold text-[#162542]">
                                {pickupText} ← {dropoffText}
                              </div>
                              <div className="text-slate-500 font-mono tabular-nums mt-0.5 flex items-center gap-2">
                                <span>#{r.id.slice(0, 8)} · {new Date(r.created_at).toLocaleString('ar-EG')}</span>
                                {gmapsUrl && (
                                  <a
                                    href={gmapsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 text-[#162542] underline font-sans"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    <span>خرائط جوجل</span>
                                  </a>
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-xs">
                              <div>الراكب: {r.rider?.full_name ?? '—'}</div>
                              <div className="text-slate-500 mt-0.5">
                                الكابتن: {r.driver?.profiles?.full_name ?? '—'} · {r.driver?.car_make ?? ''} {r.driver?.car_model ?? ''}
                              </div>
                            </td>
                            <td className="p-3 font-mono tabular-nums text-xs">
                              <div className="font-bold">{r.fare_price} ج.م كاش</div>
                              <div className="text-slate-500 mt-0.5">
                                عمولة {r.commission_percent_snapshot}% ({r.commission_amount} ج.م)
                              </div>
                            </td>
                            <td className="p-3 text-xs">
                              {r.driver_rating ? (
                                <div className="inline-flex items-center gap-1 text-amber-600 font-bold">
                                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                                  <span>{r.driver_rating}/5</span>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="p-3 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className={st.tone}>{st.text}</span>
                                {isActive && (
                                  <button
                                    type="button"
                                    onClick={() => void cancelRideAdmin(r.id)}
                                    className="px-2.5 py-1 border border-red-300 text-red-700 rounded hover:bg-red-50 whitespace-nowrap"
                                  >
                                    إلغاء إداري
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === 'ledger' && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-bold">
                  {ledgerMode === 'wallet' ? 'دفتر حركات المحافظ' : 'سجل الرقابة الإداري (Audit Log)'}
                </h2>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => setLedgerMode('wallet')}
                    className={`px-3 py-1 rounded ${ledgerMode === 'wallet' ? 'bg-white font-bold' : 'text-slate-600'}`}
                  >
                    حركات المحافظ
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerMode('audit')}
                    className={`px-3 py-1 rounded ${ledgerMode === 'audit' ? 'bg-white font-bold' : 'text-slate-600'}`}
                  >
                    سجل الرقابة
                  </button>
                </div>
              </div>

              {ledgerMode === 'wallet' ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                      <tr>
                        <th className="p-3">التوقيت</th>
                        <th className="p-3">النوع</th>
                        <th className="p-3">المبلغ</th>
                        <th className="p-3">الرصيد بعد العملية</th>
                        <th className="p-3">ملاحظة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {walletTxs.map((tx) => (
                        <tr key={tx.id}>
                          <td className="p-3 text-xs font-mono tabular-nums text-slate-500">
                            {new Date(tx.created_at).toLocaleString('ar-EG')}
                          </td>
                          <td className="p-3 text-xs font-semibold">{TX_TYPE_LABELS[tx.type] ?? tx.type}</td>
                          <td
                            className={`p-3 font-mono tabular-nums text-xs font-bold ${
                              tx.amount >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {tx.amount >= 0 ? `+${tx.amount.toFixed(2)}` : tx.amount.toFixed(2)} ج.م
                          </td>
                          <td className="p-3 font-mono tabular-nums text-xs">{tx.balance_after.toFixed(2)} ج.م</td>
                          <td className="p-3 text-xs text-slate-600">{tx.note ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-right">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                      <tr>
                        <th className="p-3">التوقيت</th>
                        <th className="p-3">الإجراء</th>
                        <th className="p-3">الكيان</th>
                        <th className="p-3">التفاصيل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="p-3 text-xs font-mono tabular-nums text-slate-500">
                            {new Date(log.created_at).toLocaleString('ar-EG')}
                          </td>
                          <td className="p-3 text-xs font-bold">{log.action}</td>
                          <td className="p-3 text-xs font-mono">{log.entity}</td>
                          <td className="p-3 text-xs font-mono text-slate-600" dir="ltr">
                            {JSON.stringify(log.new_value ?? {})}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="font-bold text-base">العمولة وحدود المحفظة والصيانة</h2>
                <div className="flex items-center justify-between text-sm">
                  <label>نسبة العمولة الافتراضية (%)</label>
                  <input
                    type="number"
                    value={commissionPct}
                    onChange={(e) => setCommissionPct(Number(e.target.value))}
                    className="border border-slate-300 rounded px-3 py-1.5 w-28 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between text-sm">
                  <label>حد السالب الافتراضي لمحفظة الكابتن (ج.م)</label>
                  <input
                    type="number"
                    value={creditLimit}
                    onChange={(e) => setCreditLimit(Number(e.target.value))}
                    className="border border-slate-300 rounded px-3 py-1.5 w-28 font-mono"
                  />
                </div>
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <label className="flex items-center justify-between text-sm font-semibold">
                    <span>تفعيل وضع الصيانة للتطبيقات</span>
                    <input
                      type="checkbox"
                      checked={maintenanceEnabled}
                      onChange={(e) => setMaintenanceEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#162542]"
                    />
                  </label>
                  <input
                    type="text"
                    value={maintenanceMessage}
                    onChange={(e) => setMaintenanceMessage(e.target.value)}
                    className="w-full border border-slate-300 rounded px-3 py-2 text-xs"
                    placeholder="رسالة الصيانة للركاب والكباتن"
                  />
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h2 className="font-bold text-base">تسعيرة أوبر المسبقة (سيارات فقط)</h2>
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div className="space-y-2 p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="font-bold text-sm">سيارة إقتصادي</div>
                    <label className="flex items-center justify-between">
                      <span>فتح العداد</span>
                      <input
                        type="number"
                        step="0.5"
                        value={economyPricing.base}
                        onChange={(e) => setEconomyPricing({ ...economyPricing, base: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>سعر الكيلو</span>
                      <input
                        type="number"
                        step="0.5"
                        value={economyPricing.per_km}
                        onChange={(e) => setEconomyPricing({ ...economyPricing, per_km: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>سعر الدقيقة</span>
                      <input
                        type="number"
                        step="0.25"
                        value={economyPricing.per_min}
                        onChange={(e) => setEconomyPricing({ ...economyPricing, per_min: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>الحد الأدنى</span>
                      <input
                        type="number"
                        value={economyPricing.min_fare}
                        onChange={(e) => setEconomyPricing({ ...economyPricing, min_fare: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                  </div>

                  <div className="space-y-2 p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="font-bold text-sm">سيارة كومفورت</div>
                    <label className="flex items-center justify-between">
                      <span>فتح العداد</span>
                      <input
                        type="number"
                        step="0.5"
                        value={comfortPricing.base}
                        onChange={(e) => setComfortPricing({ ...comfortPricing, base: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>سعر الكيلو</span>
                      <input
                        type="number"
                        step="0.5"
                        value={comfortPricing.per_km}
                        onChange={(e) => setComfortPricing({ ...comfortPricing, per_km: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>سعر الدقيقة</span>
                      <input
                        type="number"
                        step="0.25"
                        value={comfortPricing.per_min}
                        onChange={(e) => setComfortPricing({ ...comfortPricing, per_min: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>الحد الأدنى</span>
                      <input
                        type="number"
                        value={comfortPricing.min_fare}
                        onChange={(e) => setComfortPricing({ ...comfortPricing, min_fare: Number(e.target.value) })}
                        className="w-20 border border-slate-300 rounded px-2 py-1 font-mono bg-white"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-6">
                  التسعيرة والعمولة وحدود المحفظة تتحدث لحظياً في تطبيقات الركاب والكباتن فور الحفظ.
                </div>
              </section>

              <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="font-bold text-base">سياسات الحظر التلقائي وفك الحظر التلقائي وبيانات الدعم</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      هذه القواعد يحددها الأدمن هنا وتُطبَّق تلقائياً عند تجاوز الكابتن لنسبة الإلغاء، وتظهر له بوضوح في شاشة التحليلات.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">الحد الأقصى لنسبة الإلغاء (%)</label>
                    <input
                      type="number"
                      min={5}
                      max={90}
                      value={maxCancelRatePct}
                      onChange={(e) => setMaxCancelRatePct(Number(e.target.value))}
                      className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono bg-white"
                    />
                    <div className="text-[11px] text-slate-500">يتم حظر الكابتن مؤقتاً عند تخطي هذه النسبة</div>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">الحد الأدنى للرحلات قبل التقييم</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={minRidesForCancelCheck}
                      onChange={(e) => setMinRidesForCancelCheck(Number(e.target.value))}
                      className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono bg-white"
                    />
                    <div className="text-[11px] text-slate-500">خلال آخر 30 يوم من نشاط الكابتن</div>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">مدة الحظر وفك الحظر التلقائي (ساعة)</label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={autoSuspendHours}
                      onChange={(e) => setAutoSuspendHours(Number(e.target.value))}
                      className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono bg-white"
                    />
                    <div className="text-[11px] text-slate-500">ينفك الحظر تلقائياً بعد انقضاء هذه المدة</div>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">الحد الأدنى الموصى به للتقييم</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      step={0.1}
                      value={minRatingThreshold}
                      onChange={(e) => setMinRatingThreshold(Number(e.target.value))}
                      className="w-full border border-slate-300 rounded px-3 py-1.5 font-mono bg-white"
                    />
                    <div className="text-[11px] text-slate-500">يظهر كتنبيه جودة في صفحة الكابتن</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-semibold mb-1">رقم هاتف الدعم الفني</label>
                    <input
                      type="text"
                      value={supportPhone}
                      onChange={(e) => setSupportPhone(e.target.value)}
                      placeholder="01000000000"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">رقم واتساب الدعم (بصيغة دولية بدون +)</label>
                    <input
                      type="text"
                      value={supportWhatsapp}
                      onChange={(e) => setSupportWhatsapp(e.target.value)}
                      placeholder="201000000000"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void saveConfig()}
                  className="w-full py-3 bg-[#162542] text-[#F7C137] rounded-lg font-bold text-sm hover:bg-[#0F1B33]"
                >
                  حفظ كافة الإعدادات والتسعيرة وسياسات الحظر
                </button>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Driver KYC Documents & Custom Limits Modal */}
      {inspectDriver && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold">{inspectDriver.profiles?.full_name ?? 'مستندات الكابتن'}</h3>
                <p className="text-xs text-slate-500">
                  {inspectDriver.car_make} {inspectDriver.car_model} ({inspectDriver.car_year}) · {inspectDriver.plate_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectDriver(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {loadingDocs ? (
                <div className="col-span-2 py-8 text-center text-xs text-slate-500">جاري تحميل صور المستندات...</div>
              ) : (
                Object.entries(docUrls).map(([label, url]) => (
                  <div key={label} className="border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>{label}</span>
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#162542] underline font-normal"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>فتح</span>
                        </a>
                      )}
                    </div>
                    {url ? (
                      <img
                        src={url}
                        alt={label}
                        referrerPolicy="no-referrer"
                        className="w-full h-40 object-cover rounded-lg border border-slate-100 bg-slate-50"
                      />
                    ) : (
                      <div className="h-40 rounded-lg bg-slate-50 flex items-center justify-center text-xs text-slate-400">
                        غير مرفوع
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">حد سالب مخصص لهذا الكابتن (اتركه فارغاً للافتراضي)</label>
                <input
                  type="number"
                  value={customCreditInput}
                  onChange={(e) => setCustomCreditInput(e.target.value)}
                  placeholder={`الافتراضي ${creditLimit}`}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">نسبة عمولة مخصصة % (اتركها فارغة للافتراضي)</label>
                <input
                  type="number"
                  value={customCommInput}
                  onChange={(e) => setCustomCommInput(e.target.value)}
                  placeholder={`الافتراضي ${commissionPct}%`}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {isTempSuspended(inspectDriver) && (
                <button
                  type="button"
                  onClick={() => {
                    const id = inspectDriver.profile_id;
                    setInspectDriver(null);
                    void clearTempSuspension(id);
                  }}
                  className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-xs font-bold"
                >
                  فك الحظر المؤقت الآن
                </button>
              )}
              <button
                type="button"
                onClick={() => void saveDriverOverrides()}
                className="px-4 py-2 bg-[#F7C137] text-[#162542] rounded-lg text-xs font-bold"
              >
                حفظ الحدود المخصصة
              </button>
              {inspectDriver.approval_status !== 'approved' && (
                <button
                  type="button"
                  onClick={() => {
                    const id = inspectDriver.profile_id;
                    setInspectDriver(null);
                    void updateApproval(id, 'approved');
                  }}
                  className="px-4 py-2 bg-[#162542] text-[#F7C137] rounded-lg text-xs font-bold"
                >
                  اعتماد الكابتن الآن
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
