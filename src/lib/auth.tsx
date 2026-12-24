import type { Session } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { RECEIPT_THRESHOLD, db, type AppRole, type RequiredField } from "@/lib/reimbursement";
import { holdsRight, type Feature, type Right } from "@/lib/rights";

interface AuthState {
  session: Session | null;
  userId: string | null;
  roles: AppRole[];
  orgId: string | null;
  orgName: string | null;
  orgCode: string | null;
  /** Expenses at or above this amount need a receipt (organisation policy). */
  receiptThreshold: number;
  /** Claims up to this total are approved automatically on submit; 0 means off. */
  autoApproveLimit: number;
  /** Organisation policy: users may enter expenses dated in the future (off by default). */
  allowFutureDates: boolean;
  /** Organisation policy: expense fields that must be filled before a claim can be sent. */
  requiredFields: RequiredField[];
  fullName: string | null;
  loading: boolean;
  /** Admin side account (approver, admin or super admin). Never true for an employee. */
  isApprover: boolean;
  isAdmin: boolean;
  /** The organisation owner: the only one who can create and remove admins. */
  isSuperAdmin: boolean;
  /** Features the super admin turned off for the organisation. */
  disabledFeatures: string[];
  /** Rights the super admin took away from this admin. */
  deniedRights: string[];
  /** The feature is on and this person holds the right. */
  can: (right: Right) => boolean;
  featureOn: (feature: Feature) => boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

interface ProfileRow {
  org_id: string | null;
  full_name: string | null;
  organizations: {
    name: string;
    org_code: string;
    receipt_threshold: number | string;
    auto_approve_limit: number | string;
    disabled_features: string[] | null;
    allow_future_dates?: boolean | null;
    required_fields?: RequiredField[] | null;
  } | null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [orgCode, setOrgCode] = useState<string | null>(null);
  const [receiptThreshold, setReceiptThreshold] = useState(RECEIPT_THRESHOLD);
  const [autoApproveLimit, setAutoApproveLimit] = useState(0);
  const [allowFutureDates, setAllowFutureDates] = useState(false);
  const [requiredFields, setRequiredFields] = useState<RequiredField[]>([]);
  const [fullName, setFullName] = useState<string | null>(null);
  const [disabledFeatures, setDisabledFeatures] = useState<string[]>([]);
  const [deniedRights, setDeniedRights] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  // Whose profile is loaded. Until it matches the signed-in user, the app is still loading: right
  // after sign-in the session arrives a moment before the profile, and without this the app would
  // briefly think the person has no organisation and flash the setup screen.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    db.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (!data.session) setLoading(false);
    });
    const { data: sub } = db.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setRoles([]);
        setOrgId(null);
        setOrgName(null);
        setOrgCode(null);
        setReceiptThreshold(RECEIPT_THRESHOLD);
        setAutoApproveLimit(0);
        setRequiredFields([]);
        setFullName(null);
        setDisabledFeatures([]);
        setDeniedRights([]);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id ?? null;

  const load = useCallback(async (id: string) => {
    const [r, p, ar] = await Promise.all([
      db.from("user_roles").select("role").eq("user_id", id),
      db
        .from("profiles")
        .select(
          "org_id, full_name, organizations(name, org_code, receipt_threshold, auto_approve_limit, disabled_features, allow_future_dates, required_fields)",
        )
        .eq("id", id)
        .maybeSingle(),
      db.from("admin_rights").select("denied").eq("user_id", id).maybeSingle(),
    ]);
    if (r.error) throw r.error;
    // If the full read fails (for example a new column not readable yet), load the basics so a
    // signed-in person is never sent to onboarding by mistake.
    const basic = p.error
      ? await db
          .from("profiles")
          .select(
            "org_id, full_name, organizations(name, org_code, receipt_threshold, auto_approve_limit)",
          )
          .eq("id", id)
          .maybeSingle()
      : null;
    if (basic?.error) throw basic.error;
    const profile = (basic ? basic.data : p.data) as ProfileRow | null;
    setRoles(((r.data ?? []) as Array<{ role: AppRole }>).map((x) => x.role));
    setOrgId(profile?.org_id ?? null);
    setOrgName(profile?.organizations?.name ?? null);
    setOrgCode(profile?.organizations?.org_code ?? null);
    setReceiptThreshold(Number(profile?.organizations?.receipt_threshold ?? RECEIPT_THRESHOLD));
    setAutoApproveLimit(Number(profile?.organizations?.auto_approve_limit ?? 0));
    setAllowFutureDates(profile?.organizations?.allow_future_dates === true);
    setRequiredFields(profile?.organizations?.required_fields ?? []);
    setFullName(profile?.full_name ?? null);
    setDisabledFeatures(profile?.organizations?.disabled_features ?? []);
    setDeniedRights(((ar.data as { denied: string[] } | null)?.denied ?? []) as string[]);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true);
    // A failed read (network blip, token refresh) must never look like "no organisation": keep
    // loading and try again, waiting a little longer each time.
    const attempt = (n: number) => {
      load(userId).then(
        () => {
          if (!active) return;
          setLoadedFor(userId);
          setLoading(false);
        },
        () => {
          if (active) timer = setTimeout(() => attempt(n + 1), Math.min(500 * 2 ** n, 10_000));
        },
      );
    };
    attempt(0);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [userId, load]);

  const ready = !loading && (!userId || loadedFor === userId);

  const refresh = useCallback(async () => {
    if (userId) await load(userId);
  }, [userId, load]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      userId,
      roles,
      orgId,
      orgName,
      orgCode,
      receiptThreshold,
      autoApproveLimit,
      allowFutureDates,
      requiredFields,
      fullName,
      loading: !ready,
      isAdmin: roles.includes("admin") || roles.includes("super_admin"),
      isSuperAdmin: roles.includes("super_admin"),
      isApprover:
        roles.includes("approver") || roles.includes("admin") || roles.includes("super_admin"),
      disabledFeatures,
      deniedRights,
      can: (right: Right) => holdsRight({ roles, denied: deniedRights, disabledFeatures }, right),
      featureOn: (feature: Feature) => !disabledFeatures.includes(feature),
      refresh,
      signOut: async () => {
        await db.auth.signOut();
      },
    }),
    [
      session,
      userId,
      roles,
      orgId,
      orgName,
      orgCode,
      receiptThreshold,
      autoApproveLimit,
      allowFutureDates,
      requiredFields,
      fullName,
      ready,
      disabledFeatures,
      deniedRights,
      refresh,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
