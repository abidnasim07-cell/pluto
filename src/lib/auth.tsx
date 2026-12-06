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

import { db, type AppRole } from "@/lib/reimbursement";

interface AuthState {
  session: Session | null;
  userId: string | null;
  roles: AppRole[];
  orgId: string | null;
  orgName: string | null;
  orgCode: string | null;
  fullName: string | null;
  loading: boolean;
  isApprover: boolean;
  isAdmin: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

interface ProfileRow {
  org_id: string | null;
  full_name: string | null;
  organizations: { name: string; org_code: string } | null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [orgCode, setOrgCode] = useState<string | null>(null);
  const [fullName, setFullName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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
        setFullName(null);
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
    const [r, p] = await Promise.all([
      db.from("user_roles").select("role").eq("user_id", id),
      db
        .from("profiles")
        .select("org_id, full_name, organizations(name, org_code)")
        .eq("id", id)
        .maybeSingle(),
    ]);
    setRoles(((r.data ?? []) as Array<{ role: AppRole }>).map((x) => x.role));
    const profile = p.data as ProfileRow | null;
    setOrgId(profile?.org_id ?? null);
    setOrgName(profile?.organizations?.name ?? null);
    setOrgCode(profile?.organizations?.org_code ?? null);
    setFullName(profile?.full_name ?? null);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    load(userId).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId, load]);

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
      fullName,
      loading,
      isAdmin: roles.includes("admin"),
      isApprover: roles.includes("approver") || roles.includes("admin"),
      refresh,
      signOut: async () => {
        await db.auth.signOut();
      },
    }),
    [session, userId, roles, orgId, orgName, orgCode, fullName, loading, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
