const bankGroups = {
  '주요 은행': ['KB국민은행', 'NH농협은행', 'IBK기업은행', '신한은행', '우리은행', '하나은행'],
  '인터넷은행': ['카카오뱅크', '토스뱅크', '케이뱅크'],
  '그 밖의 은행': ['iM뱅크', 'SC제일은행', '한국씨티은행', 'KDB산업은행', 'Sh수협은행'],
  '지방은행': ['BNK부산은행', 'BNK경남은행', '광주은행', '전북은행', '제주은행'],
  '상호금융·우체국·저축은행': ['지역농축협', '회원수협', 'MG새마을금고', '신협', '산림조합', '우체국', '저축은행'],
};

export function BankSelect({ initial = '', className }: { initial?: string; className?: string }) {
  const legacy = initial && !Object.values(bankGroups).some(banks => banks.includes(initial));
  return (
    <select key={initial} name="bank" defaultValue={initial} className={className}>
      <option value="">은행 선택</option>
      {legacy && <option value={initial}>{initial} (기존 등록)</option>}
      {Object.entries(bankGroups).map(([group, banks]) => (
        <optgroup key={group} label={group}>
          {banks.map(bank => (
            <option key={bank} value={bank}>{bank === 'iM뱅크' ? 'iM뱅크 (구 대구은행)' : bank}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
