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
  setting: GroupSetting;
  members: Member[];
  verifyGroupPin: (pin: string) => Promise<{ ok: boolean; message?: string }>;
  selectMember: (member: Member) => void;
  logoutMember: () => void;
  logoutAll: () => void;
  verifyAdminPin: (pin: string) => Promise<{ ok: boolean; message?: string }>;
  disableAdmin: () => void;
  refreshBootstrap: () => Promise<void>;
}

const defaultSetting: GroupSetting = {
  id: 'default',
  groupName: '우리계모임',
  bankAccount: '',
  monthlyFee: 30000,
  rulesMarkdown: '',
};

const AppContext = createContext<AppContextType | undefined>(undefined);

async function postAuth(action: 'verify_group' | 'verify_admin' | 'logout_all' | 'logout', pin?: string) {
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, pin }),
      keepalive: action.startsWith('logout'),
    });
    const data = await res.json();
    return { ok: res.ok && data.ok === true, message: data.message as string | undefined, status: res.status };
  } catch {
    return { ok: false, message: '서버 연결을 확인하고 다시 시도해주세요.', status: 0 };
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [isHydrated, setIsHydrated] = useState(false);
  const [isGroupVerified, setIsGroupVerified] = useState(false);
  const [currentMember, setCurrentMember] = useState<Member | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [setting, setSetting] = useState<GroupSetting>(defaultSetting);
  const [members, setMembers] = useState<Member[]>([]);
  const session = useRef(0);

  const lock = useCallback(() => {
    session.current++;
    localStorage.removeItem('gyemoim_member_id');
    setCurrentMember(null);
    setMembers([]);
    setSetting(defaultSetting);
    setIsAdmin(false);
    setIsGroupVerified(false);
  }, []);

  const loadBootstrap = useCallback(async () => {
    const version = session.current;
    try {
      const res = await fetch('/api/bootstrap', { cache: 'no-store' });
      if (version !== session.current) return false;
      if (res.status === 401 || res.status === 403) lock();
      if (!res.ok) return false;
      const data = await res.json();
      if (version !== session.current || !Array.isArray(data.members)) return false;
      if (data.setting) setSetting(data.setting);
      setMembers(data.members);
      const savedMemberId = localStorage.getItem('gyemoim_member_id');
      setCurrentMember(data.members.find((m: Member) => m.id === savedMemberId && m.isActive) ?? null);
      return true;
    } catch {
      return false;
    }
  }, [lock]);

  const refreshBootstrap = useCallback(async () => {
    if (isGroupVerified) await loadBootstrap();
  }, [isGroupVerified, loadBootstrap]);

  useEffect(() => {
    localStorage.removeItem('gyemoim_group_verified');
    document.cookie = 'gyemoim_group_verified=; path=/; max-age=0';
    localStorage.removeItem('gyemoim_imap_config');
    localStorage.removeItem('gyemoim_is_admin');
    let active = true;
    async function hydrate() {
      try {
        const res = await fetch('/api/auth', { cache: 'no-store' });
        const data = res.ok ? await res.json() : null;
        if (!active) return;
        if (data?.isGroupVerified !== true) return lock();
        if (await loadBootstrap() && active) {
          setIsGroupVerified(true);
          setIsAdmin(data.isAdmin === true);
        }
      } catch {
        if (active) lock();
      } finally {
        if (active) setIsHydrated(true);
      }
    }
    void hydrate();
    return () => { active = false; };
  }, [loadBootstrap, lock]);

  useEffect(() => {
    if (!isGroupVerified) return;
    const checkSession = async () => {
      if (document.hidden) return;
      const version = session.current;
      try {
        const res = await fetch('/api/auth', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (version !== session.current) return;
        if (data.isGroupVerified !== true) lock();
        else if (data.isAdmin !== true) setIsAdmin(false);
      } catch {
        // 일시적인 연결 오류는 다음 확인 시 재시도합니다.
      }
    };
    document.addEventListener('visibilitychange', checkSession);
    const timer = window.setInterval(checkSession, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', checkSession);
      window.clearInterval(timer);
    };
  }, [isGroupVerified, lock]);

  const verifyGroupPin = async (pin: string) => {
    const res = await postAuth('verify_group', pin);
    if (!res.ok) return res;
    if (!await loadBootstrap()) {
      return { ok: false, message: '모임 정보를 불러오지 못했습니다. 쿠키와 네트워크 연결을 확인해주세요.' };
    }
    setIsGroupVerified(true);
    return { ok: true };
  };

  const selectMember = (member: Member) => {
    localStorage.setItem('gyemoim_member_id', member.id);
    setCurrentMember(member);
  };

  const logoutMember = async () => {
    if (!await disableAdmin()) return;
    localStorage.removeItem('gyemoim_member_id');
    setCurrentMember(null);
  };

  const logoutAll = async () => {
    const res = await postAuth('logout_all');
    lock();
    if (!res.ok) window.alert('서버에서 로그아웃하지 못했습니다. 공유 기기라면 브라우저의 사이트 데이터를 삭제해주세요.');
  };

  const verifyAdminPin = async (pin: string) => {
    const version = session.current;
    const res = await postAuth('verify_admin', pin);
    if (res.status === 403) lock();
    if (res.ok && version === session.current) {
      session.current++;
      setIsAdmin(true);
    }
    return res;
  };

  const disableAdmin = async () => {
    const res = await postAuth('logout');
    if (!res.ok) {
      window.alert('총무 모드를 해제하지 못했습니다. 연결을 확인하고 다시 시도해주세요.');
      return false;
    }
    session.current++;
    setIsAdmin(false);
    return true;
  };

  return (
    <AppContext.Provider
      value={{
        isHydrated,
        isGroupVerified,
        currentMember,
        isAdmin,
        setting,
        members,
        verifyGroupPin,
        selectMember,
        logoutMember,
        logoutAll,
        verifyAdminPin,
        disableAdmin,
        refreshBootstrap,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
