'use client';

import { createContext, useContext } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from './AppContext';

// All entry points use the same treasurer-code dialog in AppShell.
export const TreasurerPrompt = createContext<(() => void) | null>(null);

export function TreasurerMode() {
  const prompt = useContext(TreasurerPrompt);
  const { currentMember, canElevate, isAdmin, disableAdmin } = useApp();
  if (!currentMember || !canElevate || (!isAdmin && !prompt)) return null;

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="min-w-0 flex-auto">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <ShieldCheck size={17} className="shrink-0" />
          <span className="truncate">{currentMember.name}님 · {isAdmin ? '총무 모드' : '회원 모드'}</span>
        </h2>
        <p className="mt-1 text-xs leading-5 text-slate-600">
          {isAdmin ? '총무 모드를 꺼도 현재 회원으로 계속 이용할 수 있어요.'
            : '총무 코드를 입력하면 로그아웃 없이 회원 관리와 정산을 할 수 있어요.'}
        </p>
      </div>
      <button type="button" onClick={isAdmin ? disableAdmin : prompt ?? undefined}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-[#FEE500] hover:bg-slate-800 sm:w-auto">
        {isAdmin ? '회원 모드로 전환' : '총무로 전환'}
      </button>
    </section>
  );
}
