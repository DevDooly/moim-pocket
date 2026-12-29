'use client';

import { publicDemo } from '@/lib/deployment';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  Save,
  UserPlus,
  UserCheck,
  UserX,
  Trash2,
  Database,
  Download,
  Upload,
  ShieldAlert,
  Edit2,
  KeyRound,
} from 'lucide-react';
import { type Member, useApp } from '@/components/AppContext';
import { TreasurerProfile } from './TreasurerProfile';
import { MemberEditor } from './MemberEditor';
import { TreasurerMode } from '@/components/TreasurerMode';

export default function SettingsPage() {
  const { currentMember, isAdmin, canElevate, refreshBootstrap, reloadIdentity, logoutAll } = useApp();
  const [treasurer, setTreasurer] = useState<string | null>();
  const [groupName, setGroupName] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [monthlyFee, setMonthlyFee] = useState<number>(30000);
  const [members, setMembers] = useState<Member[]>([]);
  const [editing, setEditing] = useState<Member | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Member | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [savingSetting, setSavingSetting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [temporary, setTemporary] = useState<{ id: string; pin: string } | null>(null);

  // 멤버 추가 상태
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<'MEMBER' | 'ADMIN'>('MEMBER');

  const fetchSettings = useCallback(async () => {
    const res = await fetch('/api/settings', { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '설정을 불러오지 못했습니다.');
    setTreasurer(data.treasurerMemberId);
    if (data.setting) {
      setGroupName(data.setting.groupName || '');
      setBankAccount(data.setting.bankAccount || '');
      setMonthlyFee(Number(data.setting.monthlyFee || 30000));
    }
    if (data.members) {
      setMembers(data.members);
    }
  }, []);

  useEffect(() => {
    fetchSettings().catch(() => setError('설정을 불러오지 못했습니다. 다시 로그인해주세요.'));
  }, [fetchSettings]);

  useEffect(() => {
    if (!temporary) return;
    const hide = () => setTemporary(null);
    const timer = window.setTimeout(hide, 60_000);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [temporary]);

  const handleSaveSetting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSetting(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_setting',
          groupName,
          bankAccount,
          monthlyFee,
        }),
      });
      if (!res.ok) return alert((await res.json()).error || '설정을 저장하지 못했습니다.');
      await refreshBootstrap();
      alert('모임 기본 설정이 저장되었습니다.');
    } catch {
      alert('모임 기본 설정을 저장하지 못했습니다. 연결을 확인해주세요.');
    } finally {
      setSavingSetting(false);
    }
  };

  const saveMember = async (body: Record<string, string | boolean>) => {
    if (!isAdmin || busy) return;
    setDeleting(null);
    setDeleted(false);
    setSavedId(null);
    setBusy(true);
    setTemporary(null);
    setError('');
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) return setError((await res.json()).error || '회원 정보를 저장하지 못했습니다.');
      if (body.action === 'delete_member') {
        setMembers(previous => previous.filter(row => row.id !== body.id));
        setDeleted(true);
        await reloadIdentity().catch(() => setError('삭제를 완료했습니다. 최신 목록은 새로고침해서 확인하세요.'));
        return;
      }
      if (body.action === 'add_member') setNewMemberName('');
      await fetchSettings();
      await refreshBootstrap();
    } catch {
      setError('저장 결과를 확인할 수 없습니다. 새로고침 후 다시 시도해주세요.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (newMemberName.trim()) {
      void saveMember({ action: 'add_member', name: newMemberName.trim(), role: newMemberRole });
    }
  };

  const closeDeniedEditor = useCallback(() => {
    setEditing(null);
    setError('총무 권한을 확인해 주세요.');
    void refreshBootstrap();
  }, [refreshBootstrap]);

  const issuePin = async (member: Member) => {
    if (!isAdmin || busy || !member.isActive || member.role === 'ADMIN') return;
    if (!confirm(`${member.name}님의 임시 PIN을 발급할까요? 기존 PIN과 로그인은 무효가 됩니다. 본인 확인 후 발급해주세요.`)) return;
    setBusy(true);
    setTemporary(null);
    setError('');
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_pin', memberId: member.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.temporaryPin) return setError(data.error || '임시 PIN을 발급하지 못했습니다.');
      if (document.hidden) return setError('보안을 위해 임시 PIN을 숨겼습니다. 필요하면 재발급해주세요.');
      setTemporary({ id: member.id, pin: data.temporaryPin });
    } catch {
      setError('발급 결과를 확인할 수 없습니다. 연결을 확인하고 다시 시도해주세요.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreDb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm(publicDemo
      ? '공유 중인 가상 모임 전체를 이 데모 백업 시점으로 되돌릴까요? 현재 방문자도 로그아웃됩니다.'
      : '선택한 SQLite DB 파일로 현재 데이터를 복원(덮어쓰기)하시겠습니까?')) {
      e.target.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await fetch('/api/backup', { method: 'POST', body: formData });
      if (!res.ok) return alert((await res.json()).error || '복원에 실패했습니다.');
      await reloadIdentity();
      alert('복원이 완료되었습니다. 다시 로그인해주세요.');
    } catch {
      alert('복원 결과를 확인하지 못했습니다. 페이지를 새로고침해주세요.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4">
      {/* 상단 세그먼트 탭: 회칙/게시판 vs 설정/백업 */}
      <div className="flex bg-slate-200/80 p-1 rounded-2xl">
        <Link
          href="/board"
          className="flex-1 py-2 text-center text-xs font-extrabold rounded-xl text-slate-500 hover:text-slate-900"
        >
          📌 모임 회칙 & 자유게시판
        </Link>
        <Link
          href="/settings"
          className="flex-1 py-2 text-center text-xs font-extrabold rounded-xl bg-white text-slate-900 shadow-xs"
        >
          ⚙️ 설정 & 데이터 백업
        </Link>
      </div>

      {!isAdmin && canElevate && <TreasurerMode />}
      {!isAdmin && !canElevate && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-center gap-3 text-xs text-amber-900">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
          <div>
            <p className="font-extrabold">총무 전용 설정 페이지 안내</p>
            <p className="text-amber-700 mt-0.5">
              모임 설정은 총무가 관리합니다. 본인의 연락처와 계좌는 내 정보에서 수정할 수 있습니다.
            </p>
          </div>
        </div>
      )}

      {isAdmin && treasurer !== undefined && <TreasurerProfile members={members} linkedId={treasurer} />}
      {isAdmin && editing && (
        <MemberEditor key={editing.id} member={editing} onClose={() => setEditing(null)} onDenied={closeDeniedEditor}
          onSaved={updated => {
            setEditing(null);
            setMembers(list => list.map(row => row.id === updated.id ? { ...row, ...updated } : row));
            setSavedId(updated.id);
            void reloadIdentity().catch(() => setError('저장했지만 회원 목록을 갱신하지 못했어요. 새로고침해 주세요.'));
          }} />
      )}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
      {/* ① 모임 기본 정보 설정 */}
      <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-3">
        <h3 className="font-extrabold text-sm text-slate-900">모임 기본 정보 설정</h3>
        <form onSubmit={handleSaveSetting} className="space-y-3 text-xs">
          <div>
            <label className="block font-bold text-slate-600 mb-1">모임 이름</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 disabled:bg-slate-50"
              required
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">
              모임통장 계좌번호 (홈 화면 원클릭 복사용)
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
              placeholder="예: 카카오뱅크 3333-01-2345678 (홍길동)"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-600 mb-1">월 기본 회비 (원)</label>
            <input
              type="number"
              disabled={!isAdmin}
              value={monthlyFee}
              onChange={(e) => setMonthlyFee(Number(e.target.value))}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 disabled:bg-slate-50 font-bold"
              required
            />
          </div>

          {isAdmin && (
            <button
              type="submit"
              disabled={savingSetting}
              className="w-full py-3 rounded-xl bg-slate-900 text-[#FEE500] font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{savingSetting ? '저장 중...' : '모임 기본 정보 저장'}</span>
            </button>
          )}
        </form>
      </section>

      {/* ② 멤버 관리 (Soft Delete 지원) */}
      <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-3">
        <div>
          <h3 className="font-extrabold text-sm text-slate-900">{isAdmin ? '회원 관리' : '모임 회원'}</h3>
          <Link className="text-sm font-bold text-blue-700" href={isAdmin ? '/settlement?tab=contacts' : '/profile'}>
            {isAdmin ? '회원별 주소 · 연락처 · 정산 계좌 관리 →' : '내 정보 수정 →'}
          </Link>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            {isAdmin ? '회원별로 정보 보기·수정을 누르면 이름, 연락처, 주소, 차량과 계좌를 확인하고 수정할 수 있습니다.' : '닉네임은 모임에 공개됩니다. 실명과 연락처는 내 정보에서 등록하세요.'}
          </p>
          {isAdmin && (
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              총무가 추가한 회원이나 개인 PIN을 잊은 회원에게는 본인 확인 후 임시 PIN을 발급하세요.
              24시간 안에 로그인하면서 새 PIN으로 바꿔야 합니다. 휴면 회원은 복구하거나 삭제할 수 있습니다.
            </p>
          )}
        </div>

        {isAdmin && (
          <form onSubmit={handleAddMember} className="flex gap-1.5 text-xs">
            <input
              type="text"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              placeholder="공개 닉네임"
              aria-label="신규 회원 공개 닉네임"
              maxLength={20}
              className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-slate-200"
              required
            />
            <select
              aria-label="신규 회원 역할"
              value={newMemberRole}
              onChange={(e) => setNewMemberRole(e.target.value as 'MEMBER' | 'ADMIN')}
              className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-bold"
            >
              <option value="MEMBER">일반 회원</option>
              <option value="ADMIN">총무</option>
            </select>
            <button
              type="submit"
              disabled={busy || !newMemberName.trim()}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-slate-900 text-[#FEE500] font-extrabold shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>추가</span>
            </button>
          </form>
        )}

        {error && <p className="text-xs text-rose-700" role="alert">{error}</p>}
        {isAdmin && deleted && <p className="text-xs font-medium text-emerald-700" role="status">회원 삭제를 완료했습니다.</p>}
        <div className="divide-y divide-slate-100">
          {members.map((member) => (
            <div
              key={member.id}
              className="py-2.5 flex flex-wrap gap-2 items-center justify-between text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`font-extrabold break-all ${
                    member.isActive ? 'text-slate-900' : 'text-slate-400 line-through'
                  }`}
                >
                  {member.name}
                </span>
                {(member.role === 'ADMIN' || member.id === treasurer) && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#FEE500] text-slate-900 text-[10px] font-extrabold">
                    총무
                  </span>
                )}
                {!member.isActive && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">
                    휴면/탈퇴
                  </span>
                )}
              </div>

              {isAdmin && deleting?.id !== member.id && (
                <div className="flex flex-wrap justify-end items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => { setDeleting(null); setDeleted(false); setSavedId(null); setTemporary(null); setError(''); setEditing(member); }}
                    disabled={busy}
                    aria-label={`${member.name} 정보 보기·수정`}
                    className="inline-flex items-center gap-1 px-2 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 font-bold text-[11px] text-blue-800 disabled:opacity-50"
                  >
                    <Edit2 className="w-3 h-3" />
                    정보 보기·수정
                  </button>
                  {member.isActive && member.role !== 'ADMIN' && member.id !== treasurer && (
                    <button
                      onClick={() => issuePin(member)}
                      disabled={busy}
                      aria-label={`${member.name} 임시 PIN 발급`}
                      className="inline-flex items-center gap-1 px-2 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 font-bold text-[11px] text-amber-900 disabled:opacity-50"
                    >
                      <KeyRound className="w-3 h-3" />
                      임시 PIN 발급
                    </button>
                  )}
                  {member.id !== currentMember?.id && member.id !== treasurer && (
                    <button
                      onClick={() => saveMember({ action: 'update_member', id: member.id, isActive: !member.isActive })}
                      disabled={busy}
                      aria-label={`${member.name} ${member.isActive ? '휴면처리' : '복구'}`}
                      className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg font-bold text-[11px] ${
                        member.isActive
                          ? 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {member.isActive ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                      {member.isActive ? '휴면처리' : '복구'}
                    </button>
                  )}
                  {!member.isActive && member.id !== currentMember?.id && member.id !== treasurer && (
                    <button type="button" disabled={busy} aria-label={`${member.name} 회원 삭제`}
                      onClick={() => {
                        setDeleting(member);
                        setDeleted(false);
                        setTemporary(null);
                        setError('');
                        setSavedId(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-100">
                      <Trash2 className="h-3 w-3" />삭제
                    </button>
                  )}
                </div>
              )}
              {isAdmin && !member.isActive && deleting?.id === member.id && (
                <div className="w-full space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-950"
                  role="group" aria-label="휴면 회원 삭제 확인"
                  onKeyDown={event => { if (event.key === 'Escape') setDeleting(null); }}>
                  <p className="break-words font-extrabold">{deleting.name}님{deleting.role === 'ADMIN' ? '의 총무 계정' : '의 회원 계정'}을 삭제할까요?</p>
                  <p className="leading-5">개인정보와 로그인 정보는 삭제되며 복구할 수 없습니다. 기존 장부와 정산 등에는 ‘삭제된 회원’으로 남습니다. 작성한 글과 메모는 유지됩니다.</p>
                  <div className="flex justify-end gap-2">
                    <button type="button" className="rounded-xl bg-white px-4 py-2.5 font-bold"
                      onClick={() => setDeleting(null)}>취소</button>
                    <button type="button" disabled={busy}
                      onClick={() => saveMember({ action: 'delete_member', id: deleting.id, expectedName: deleting.name })}
                      className="rounded-xl bg-rose-700 px-4 py-2.5 font-bold text-white disabled:opacity-50">
                      영구 삭제
                    </button>
                  </div>
                </div>
              )}
              {isAdmin && savedId === member.id && (
                <p role="status" className="w-full text-right font-medium text-emerald-700">회원 정보를 저장했습니다.</p>
              )}
              {isAdmin && temporary?.id === member.id && (
                <div className="w-full rounded-xl bg-amber-50 p-3 text-amber-950" role="status">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">임시 PIN <strong className="ml-2 select-all text-lg tracking-widest">{temporary.pin}</strong></p>
                    <button onClick={() => setTemporary(null)} className="rounded-lg bg-white px-3 py-2 font-semibold">숨기기</button>
                  </div>
                  <p className="leading-relaxed mt-1">해당 회원에게만 따로 전달하세요. 1분이 지나거나 다른 탭으로 이동하면 화면에서 사라집니다.</p>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
      </div>

      {/* ③ 데이터 백업 / 복원 (총무 전용) */}
      <section className="bg-slate-900 text-white rounded-2xl p-4 shadow-md space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-[#FEE500]" />
          <h3 className="font-extrabold text-sm text-[#FEE500]">
            {publicDemo ? '가상 모임 백업 및 복원' : 'SQLite 데이터베이스 원클릭 백업 & 복원'}
          </h3>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          {publicDemo
            ? '이 데모에서 만든 암호화 백업(.moim-demo)만 복원할 수 있습니다. 운영 DB와 사진 원본은 포함하지 않습니다.'
            : '백업 파일에는 모임 기록과 회원의 실명, 연락처, 주소, 계좌 정보가 모두 들어 있습니다. 총무만 접근할 수 있는 곳에 보관하세요.'}
        </p>

        {isAdmin ? (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <a
              href="/api/backup"
              download
              className="py-3 rounded-xl bg-[#FEE500] hover:bg-yellow-300 text-slate-900 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-xs"
            >
              <Download className="w-4 h-4" />
              <span>DB 파일 백업 다운로드</span>
            </a>

            <label className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer border border-slate-700">
              <Upload className="w-4 h-4 text-slate-300" />
              <span>DB 백업 파일 복원</span>
              <input
                type="file"
                accept={publicDemo ? '.moim-demo' : '.db,.sqlite,.sqlite3'}
                onChange={handleRestoreDb}
                className="hidden"
              />
            </label>
          </div>
        ) : (
          <p className="text-xs text-amber-300 font-semibold">
            * 데이터 백업 및 복원 기능은 총무 모드 활성화 후 사용할 수 있습니다.
          </p>
        )}
      </section>

      {/* 기기 잠금 초기화 */}
      <div className="text-center pt-2">
        <button
          onClick={logoutAll}
          className="text-xs text-slate-400 hover:text-rose-600 underline font-medium"
        >
          모임 입장 코드 잠금화면으로 돌아가기 (전체 로그아웃)
        </button>
      </div>
    </div>
  );
}
