import { useState } from 'react';
import { MapPin, ContactRound } from 'lucide-react';
import { region, regions, suggest } from '@/lib/places';
import { Person, TravelEvent, Profile } from '@/lib/trip';
import { BankSelect } from '@/components/BankSelect';
import { HomeAddress } from '@/components/HomeAddress';
import { VehicleSelect } from '@/components/VehicleSelect';

export function Directory({ people, save }: { people: Person[]; save: (p: Profile) => void }) {
  const [id, choose] = useState(people.find((p) => p.isActive)?.id || people[0]?.id);
  const p = people.find((p) => p.id === id);
  const [override, setOverride] = useState(p?.contact?.region || '');
  const [address, setAddress] = useState(p?.contact?.address || '');
  if (!p) return <p>설정에서 회원을 추가하세요.</p>;
  return (
    <section className="panel space-y-4">
      <h2>
        <ContactRound />
        회원 정보
      </h2>
      <p>
        실명과 연락처는 본인과 총무만 볼 수 있습니다. 여행지 추천은 시·군만으로 가능하며, 자차 거리 계산에는 도로명과
        건물번호 또는 지번이 필요합니다. 동·호수는 생략하세요. 정보는 서버 DB와 백업에 포함됩니다.
      </p>
      <label>
        회원 선택
        <select
          value={id}
          onChange={(e) => {
            const c = people.find((m) => m.id === e.target.value)?.contact;
            choose(e.target.value);
            setAddress(c?.address || '');
            setOverride(c?.region || '');
          }}
        >
          {people.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.isActive ? '' : ' (휴면)'} · {m.contact?.account ? '계좌 등록' : '계좌 미등록'}
            </option>
          ))}
        </select>
      </label>
      <form
        key={id}
        className="space-y-4"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const val = (key: string) => String(f.get(key) || '').trim();
          save({
            memberId: id,
            realName: val('realName'),
            vehicle: val('vehicle'),
            address,
            region: override,
            phone: val('phone'),
            bank: val('bank'),
            holder: val('holder'),
            account: val('account'),
            version: p.contact?.version || 0,
          });
        }}
      >
        <div className="trip-fields">
          <label>
            이름 (비공개)
            <input name="realName" maxLength={40} defaultValue={p.contact?.realName} />
          </label>
          <label>
            추천 출발지
            <select value={override} onChange={(e) => setOverride(e.target.value)}>
              <option value="">주소 자동 인식 · {region(address) || '미인식'}</option>
              {regions.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            휴대폰 번호
            <input name="phone" type="tel" defaultValue={p.contact?.phone} />
          </label>
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <HomeAddress value={address} onChange={next => { setAddress(next); setOverride(''); }} />
          <VehicleSelect initial={p.contact?.vehicle} />
        </div>
        <div className="trip-fields">
          <label>
            은행
            <BankSelect initial={p.contact?.bank} />
          </label>
          <label>
            계좌번호
            <input name="account" inputMode="numeric" defaultValue={p.contact?.account} />
          </label>
          <label>
            예금주
            <input name="holder" placeholder={p.name} defaultValue={p.contact?.holder} />
          </label>
        </div>
        <button className="primary">회원 정보 저장</button>
      </form>
    </section>
  );
}

export function Planner({
  people,
  events,
  select,
  create,
  initial,
}: {
  people: Person[];
  events: TravelEvent[];
  select: (id: string) => void;
  create: (title: string, location: string, date: string, ids: string[]) => void;
  initial: string[];
}) {
  const active = people.filter((p) => p.isActive);
  const [ids, setIds] = useState(initial.length ? initial : active.map((p) => p.id));
  const [place, setPlace] = useState('');
  const history = events.filter(
    (e) => Date.parse(e.startAt) < Date.now() && (e.settlement?.data.destination || e.location),
  );
  const origins = people
    .filter((p) => ids.includes(p.id))
    .map((p) => p.contact?.region || region(p.contact?.address || ''))
    .filter(Boolean);
  const choices = suggest(
    origins,
    history.map((e) => e.settlement?.data.destination || e.location || ''),
  );
  return (
    <div className="grid lg:grid-cols-[1.35fr_1fr] gap-4 items-start">
      <section className="panel space-y-4">
        <h2>
          <MapPin />
          함께 가기 좋은 곳
        </h2>
        <p>
          선택한 회원의 출발지 {origins.length}/{ids.length}곳 기준입니다. 과거 일정의 장소를 제외하고
          평균 거리와 가장 먼 사람의 거리가 짧은 순으로 추천합니다.
        </p>
        <div className="flex flex-wrap gap-3">
          {active.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={(e) =>
                  setIds(e.target.checked ? [...ids, p.id] : ids.filter((i) => i !== p.id))
                }
              />
              {p.name} · {p.contact?.region || region(p.contact?.address || '') || '미등록'}
            </label>
          ))}
        </div>
        {!origins.length && <p>회원 정보에서 집 주소를 입력하거나 가까운 출발지를 지정하세요.</p>}
        {choices.map((c) => (
          <div className="flex justify-between items-center border-t pt-3 gap-2" key={c.city}>
            <div>
              <strong>
                {c.city} · {c.spot}
              </strong>
              <p>
                편도 직선거리 약 {c.average} km · 최장 {c.max} km
              </p>
              <a
                href={'https://map.naver.com/p/search/' + encodeURIComponent(c.city + ' ' + c.spot)}
                target="_blank"
                rel="noreferrer"
              >
                지도 보기 ↗
              </a>
            </div>
            <button onClick={() => setPlace(c.city + ' ' + c.spot)}>
              {place === c.city + ' ' + c.spot ? '선택됨' : '선택'}
            </button>
          </div>
        ))}
        <p>시·군 중심 기준 추정치입니다. 실제 주행거리와 다르며 도로·선박 경로는 반영하지 않습니다.</p>
      </section>
      <div className="space-y-4">
        <form
          className="panel space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            create(
              String(f.get('title')).trim() || place.trim(),
              place.trim(),
              String(f.get('date')),
              ids,
            );
          }}
        >
          <h2>여행 일정 등록</h2>
          <label>
            여행지
            <input
              required
              pattern=".*\S.*"
              maxLength={250}
              placeholder="여행지 주소 또는 장소명"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
          </label>
          <label>
            일정 이름
            <input name="title" placeholder="비워 두면 여행지로 등록" />
          </label>
          <label>
            출발일
            <input name="date" type="date" required />
          </label>
          <p>
            과거 날짜로 등록하면 이전 여행 목록에 포함됩니다. 장소와 일정 이름은 전체 회원에게
            공개됩니다. 선택한 출발 인원은 정산 초안에만 반영됩니다.
          </p>
          <button className="primary">일정 등록 후 정산 열기</button>
        </form>
        <section className="panel space-y-3">
          <h2>이전 여행지 · 모임 장소</h2>
          {!history.length && <p>장소가 있는 지난 일정이 없습니다.</p>}
          {history.map((e) => (
            <div className="trip-line" key={e.id}>
              <strong>{e.settlement?.data.destination || e.location}</strong>
              <p>
                {new Date(e.startAt).toLocaleDateString('ko-KR')} · {e.title}
              </p>
              <button onClick={() => select(e.id)}>정산 내역 보기</button>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
