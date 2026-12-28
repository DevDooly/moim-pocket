'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

export interface Member {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  joinedAt: string;
}

export interface GroupSetting {
  id: string;
  groupName: string;
  bankAccount: string;
  monthlyFee: number;
  rulesMarkdown: string;
}

interface AppContextType {
  isHydrated: boolean;
  isGroupVerified: boolean;
  currentMember: Member | null;
  isAdmin: boolean;
  canElevate: boolean;
  setting: GroupSetting;
  members: Member[];
  verifyGroupPin: (pin: string) => Promise<{ ok: boolean; message?: string }>;
  reloadIdentity: () => Promise<void>;
  logoutMember: () => Promise<void>;
  logoutAll: () => Promise<void>;
  verifyAdminPin: (pin: string) => Promise<{ ok: boolean; message?: string }>;
  disableAdmin: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
}

const defaultSetting: GroupSetting = {
  id: 'default',
  groupName: '우리계모임',
  bankAccount: '',
  monthlyFee: 30000,
  rulesMarkdown: '',
};

const anonymous = {
  isGroupVerified: false,
  currentMember: null as Member | null,
  isAdmin: false,
  canElevate: false,
  members: [] as Member[],
  setting: defaultSetting,
};

const AppContext = createContext<AppContextType | undefined>(undefined);

async function postAuth(action: 'verify_group' | 'verify_admin' | 'logout_all' | 'logout_member' | 'logout', pin?: string) {
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, pin }),
      keepalive: action.startsWith('logout'),
    });
    const data = await res.json();
    return { ok: res.ok && data.ok === true, message: data.message || data.error, status: res.status };
  } catch {
    return { ok: false, message: '서버 연결을 확인하고 다시 시도해주세요.', status: 0 };
  }
}

async function getSession() {
  const res = await fetch('/api/auth', { cache: 'no-store' });
  if (!res.ok) throw new Error('로그인 상태를 확인할 수 없습니다.');
  return await res.json() as { isGroupVerified: boolean; memberId: string | null; isAdmin: boolean; canElevate: boolean };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [isHydrated, setIsHydrated] = useState(false);
  const [identity, setIdentity] = useState(anonymous);
  const [suspended, setSuspended] = useState(false);
  const version = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);

  const lock = useCallback(() => {
    version.current++;
    setIdentity(anonymous);
    setSuspended(false);
  }, []);

  // Resolve the current member only from the authenticated server session.
  const sync = useCallback(async () => {
    const current = ++version.current;
    try {
      const session = await getSession();
      if (current !== version.current) return;
      if (session.isGroupVerified !== true) return lock();
      const res = await fetch('/api/bootstrap', { cache: 'no-store' });
      if (!res.ok) throw new Error('모임 정보를 불러오지 못했습니다.');
      const data = await res.json();
      if (current !== version.current) return;
      const members: Member[] = data.members;
      const currentMember = members.find(m => m.id === session.memberId && m.isActive) ?? null;
      setIdentity({
        isGroupVerified: true,
        currentMember,
        isAdmin: !!currentMember && session.isAdmin === true,
        canElevate: !!currentMember && session.canElevate === true,
        members,
        setting: { ...defaultSetting, ...data.setting },
      });
      setSuspended(document.hidden);
    } catch (error) {
      if (current !== version.current) return;
      lock();
      throw error;
    }
  }, [lock]);

  const refreshBootstrap = useCallback(async () => {
    try {
      await sync();
    } catch {
      // A failed identity check already locked the app.
    }
  }, [sync]);

  const reloadIdentity = useCallback(async () => {
    channel.current?.postMessage('refresh');
    await sync();
  }, [sync]);

  useEffect(() => {
    for (const key of ['gyemoim_group_verified', 'gyemoim_member_id', 'gyemoim_imap_config', 'gyemoim_is_admin']) {
      localStorage.removeItem(key);
    }
    document.cookie = 'gyemoim_group_verified=; path=/; max-age=0';
    let active = true;
    const hydrate = async () => {
      lock();
      setIsHydrated(false);
      await refreshBootstrap();
      if (active) setIsHydrated(true);
    };
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('moim-session');
      channel.current.onmessage = () => void hydrate();
    }
    void hydrate();
    return () => {
      active = false;
      version.current++;
      channel.current?.close();
      channel.current = null;
    };
  }, [lock, refreshBootstrap]);

  useEffect(() => {
    if (!identity.isGroupVerified) return;
    let active = true;
    const check = async () => {
      if (document.hidden) return;
      const current = version.current;
      try {
        const session = await getSession();
        if (!active || current !== version.current) return;
        if (session.isGroupVerified !== true) return lock();
        if (session.memberId !== (identity.currentMember?.id ?? null) || session.isAdmin !== identity.isAdmin || session.canElevate !== identity.canElevate) {
          setSuspended(true);
          await refreshBootstrap();
        }
      } catch {
        if (active && current === version.current) lock();
      } finally {
        if (active && !document.hidden) setSuspended(false);
      }
    };
    const onVisibility = () => {
      if (document.hidden) setSuspended(true);
      else void check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(check, 60_000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [identity, lock, refreshBootstrap]);

  const verify = async (action: 'verify_group' | 'verify_admin', pin: string) => {
    const res = await postAuth(action, pin);
    if (!res.ok) {
      if (res.status === 403) await refreshBootstrap();
      return res;
    }
    try {
      await reloadIdentity();
      return res;
    } catch {
      return { ok: false, message: '로그인 상태를 확인하지 못했습니다. 연결을 확인하고 다시 시도해주세요.' };
    }
  };

  const logout = async (action: 'logout' | 'logout_member' | 'logout_all') => {
    lock();
    setIsHydrated(false);
    const res = await postAuth(action);
    channel.current?.postMessage('refresh');
    if (res.ok && action !== 'logout_all') await refreshBootstrap();
    setIsHydrated(true);
    if (!res.ok) window.alert('서버에서 로그아웃하지 못했습니다. 공유 기기라면 브라우저의 사이트 데이터를 삭제해주세요.');
  };

  return (
    <AppContext.Provider
      value={{
        isHydrated,
        ...identity,
        verifyGroupPin: (pin) => verify('verify_group', pin),
        reloadIdentity,
        logoutMember: () => logout('logout_member'),
        logoutAll: () => logout('logout_all'),
        verifyAdminPin: (pin) => verify('verify_admin', pin),
        disableAdmin: () => logout('logout'),
        refreshBootstrap,
      }}
    >
      <div className={suspended ? 'hidden' : 'contents'}>{children}</div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
