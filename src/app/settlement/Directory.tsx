import { useRef, useState } from 'react';
import { MapPin, ContactRound } from 'lucide-react';
import { nationalSuggestions, region, regions, suggest } from '@/lib/places';
import { useApp } from '@/components/AppContext';
import { usePlannerOrigins } from './usePlannerOrigins';
import { useDestinationAddress } from './useDestinationAddress';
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
              <option value="">주소 자동 인식 · {region(address) || (address ? '카카오맵에서 조회' : '주소 없음')}</option>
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
  create: (title: string, location: string, address: string, date: string, ids: string[]) => void;
  initial: string[];
}) {
  const active = people.filter((p) => p.isActive);
  const [ids, setIds] = useState(initial.length ? initial : active.map((p) => p.id));
  const destination = useDestinationAddress();
  const registration = useRef<HTMLFormElement>(null);
  const { place, address } = destination;
  const { currentMember } = useApp();
  const departures = usePlannerOrigins(active, ids);
  const { origins, loading, missing } = departures;
  const history = events.filter(
    (e) => Date.parse(e.startAt) < Date.now() && (e.settlement?.data.destination || e.location || e.address),
  );
  const visited = history.flatMap(e => [e.location || '', e.address || '', e.settlement?.data.destination || '']);
  const choices: { city: string; spot: string; average?: number; max?: number }[] =
    origins.length ? suggest(origins, visited) : nationalSuggestions(visited);
  return (
    <div className="grid lg:grid-cols-[1.35fr_1fr] gap-4 items-start">
      <section className="panel space-y-4">
        <h2>
          <MapPin />
          함께 가기 좋은 곳
        </h2>
        <p role="status">
          {loading ? '카카오맵에서 회원의 출발지를 찾고 있어요…'
            : !ids.length ? '함께 갈 회원을 선택해 주세요.'
            : origins.length ? `선택한 ${ids.length}명 중 ${origins.length}명의 출발지를 반영했습니다. 이전 여행지를 제외하고 평균 거리와 가장 먼 사람의 거리가 짧은 순으로 추천합니다.`
            : '출발지가 없어 이전 여행지를 제외한 전국 후보를 보여드려요. 출발지를 선택하면 가까운 순으로 바뀝니다.'}
        </p>
        <div className="flex flex-wrap gap-3">
          {active.map((p) => {
            const origin = departures.resolve(p);
            return (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={(e) =>
                  setIds(e.target.checked ? [...ids, p.id] : ids.filter((i) => i !== p.id))
                }
              />
              {p.name} · {typeof origin === 'string' ? origin || (p.contact?.address && loading ? '조회 중' : '출발지 선택') : origin.label}
            </label>
            );
          })}
        </div>
        {departures.partial && !loading && (
          <div className="flex items-center justify-between gap-2">
            <p>일부 주소는 지도에서 찾지 못해 확인 가능한 지역만 반영했어요.</p>
            <button type="button" className="shrink-0" onClick={departures.retry}>다시 조회</button>
          </div>
        )}
        {!!missing.length && (
          <div className="space-y-2 rounded-xl bg-slate-50 p-3">
            <p>출발지를 찾지 못한 회원은 이번 추천에만 사용할 지역을 선택하세요. 회원 정보는 바뀌지 않아요.</p>
            {missing.map(p => {
              const selected = departures.overrides[p.id];
              return (
                <div className="flex flex-wrap items-end gap-2" key={p.id}>
                  <label className="flex-1">
                    {p.name} 출발지
                    <select value={typeof selected === 'string' ? selected : selected ? 'device' : ''}
                      onChange={e => departures.setOrigin(p.id, e.target.value)}>
                      <option value="">지역 선택</option>
                      {typeof selected === 'object' && <option disabled value="device">내 현재 위치</option>}
                      {regions.map(r => <option key={r}>{r}</option>)}
                    </select>
                  </label>
                  {currentMember?.id === p.id && (
                    <button type="button" disabled={departures.locating} onClick={() => departures.locateMe(p.id)}>
                      {departures.locating ? '확인 중…' : '내 현재 위치 사용'}
                    </button>
                  )}
                </div>
              );
            })}
            {departures.message && <p role="alert">{departures.message}</p>}
          </div>
        )}
        {!loading && !!ids.length && !choices.length && <p>이전 여행지를 제외하면 남은 후보가 없어요. 여행지를 직접 검색해 주세요.</p>}
        {!loading && !!ids.length && choices.map((c) => (
          <div className="flex justify-between items-center border-t pt-3 gap-2" key={c.city}>
            <div>
              <strong>
                {c.city} · {c.spot}
              </strong>
              {c.average !== undefined && <p>
                편도 직선거리 약 {c.average} km · 최장 {c.max} km
              </p>}
              <a
                href={'https://map.naver.com/p/search/' + encodeURIComponent(c.city + ' ' + c.spot)}
                target="_blank"
                rel="noreferrer"
              >
                지도 보기 ↗
              </a>
            </div>
            <button type="button" className="shrink-0"
              disabled={destination.loading && destination.choice?.city === c.city}
              onClick={() => {
                void destination.select(c);
                if (window.matchMedia('(max-width: 1023px)').matches)
                  registration.current?.scrollIntoView({ block: 'start' });
              }}>
              {place !== c.city + ' ' + c.spot ? '선택' : destination.loading ? '조회 중…' : '선택됨'}
            </button>
          </div>
        ))}
        <p>출발 지역을 직접 지정하면 우선 적용합니다. 그 외에는 기본 주소를 카카오맵에서 조회합니다. 추천 거리는 대략적인 직선거리이며 정산에는 실제 도로 거리를 사용합니다.</p>
      </section>
      <div className="space-y-4">
        <form ref={registration}
          className="panel scroll-mt-20 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (destination.loading) return;
            const f = new FormData(e.currentTarget);
            create(
              String(f.get('title')).trim() || place.trim(),
              place.trim(),
              address.trim(),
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
              placeholder="예) 가평 자라섬"
              value={place}
              onChange={(e) => destination.changePlace(e.target.value)}
            />
          </label>
          <HomeAddress purpose="destination" place={place} value={address}
            onEdit={destination.cancel} onChange={destination.changeAddress} />
          {destination.message && <p role="status">{destination.message}</p>}
          {destination.candidates?.map(item => (
            <button type="button" className="block w-full text-left" key={item.address}
              onClick={() => destination.changeAddress(item.address)}>
              {item.building}
              <span className="block text-xs font-normal">{item.address}</span>
            </button>
          ))}
          {destination.choice && !destination.loading && !address && !destination.candidates?.length && (
            <button type="button" onClick={() => destination.select(destination.choice!)}>주소 다시 조회</button>
          )}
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
          <button className="primary" disabled={destination.loading}>일정 등록 후 정산 열기</button>
        </form>
        <section className="panel space-y-3">
          <h2>이전 여행지 · 모임 장소</h2>
          {!history.length && <p>장소가 있는 지난 일정이 없습니다.</p>}
          {history.map((e) => (
            <div className="trip-line" key={e.id}>
              <strong>{e.location || e.settlement?.data.destination || e.address}</strong>
              {e.address && e.address !== e.location && <p>{e.address}</p>}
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
