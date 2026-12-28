'use client';

import { useState, type FormEvent } from 'react';

export function TourKeyForm({ onSaved }: { onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const key = new FormData(form).get('key');
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch('/api/recommend/tour/key', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setNotice(result.error || '인증키를 확인하지 못했어요.');
        return;
      }
      form.reset();
      setNotice('인증을 마쳤어요. 전국 관광지를 불러옵니다.');
      onSaved();
    } catch {
      setNotice('연결 상태를 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-xl border border-teal-200 bg-teal-50/60 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-bold text-teal-800">총무 설정 · TourAPI 인증키 등록</summary>
      <form className="mt-3 space-y-2" onSubmit={submit} autoComplete="off">
        <p><a href="https://www.data.go.kr/data/15101578/openapi.do" target="_blank" rel="noreferrer">
          국문 관광정보 서비스 활용신청 ↗</a> 승인 후 공공데이터포털 마이페이지에서 일반 인증키를 복사해 주세요.</p>
        <label>
          공공데이터포털 일반 인증키
          <input required type="password" name="key" autoComplete="new-password" spellCheck={false}
            disabled={busy} maxLength={900} placeholder="인증키 붙여넣기" />
        </label>
        <p>관광공사에서 인증한 뒤 모임 서버에 암호화해 저장합니다. 저장한 키는 다시 표시하지 않아요.</p>
        {notice && <p role="status">{notice}</p>}
        <button type="submit" disabled={busy} className="primary w-full">
          {busy ? '인증 확인 중…' : '인증하고 전국 관광지 불러오기'}
        </button>
      </form>
    </details>
  );
}
