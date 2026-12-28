import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rider,drive,problem,summarize,tripSchema} from '../src/lib/trip.ts';
import {nationalSuggestions,region,suggest} from '../src/lib/places.ts';

const a={...rider('a'),mode:'자차',model:'K5',efficiency:13.7,rate:1806.19,km:137};
const b={...rider('b'),mode:'자차',model:'EV3',fuel:'전기',efficiency:5.2,rate:325.6,km:104};
const c={...rider('c'),mode:'동승'};
const base={destination:'제천',mode:'fund',riders:[a,b,c],locked:true,paid:[],
  costs:[{memberId:'c',label:'식사',amount:10001,checked:true}]};

test('자차만 실거리와 효율로 계산하고 결제자에게 원 단위로 환급',()=>{
  assert.equal(drive(a),18062);
  assert.equal(drive(b),6512);
  assert.equal(drive({...a,mode:'동승'}),0);
  assert.equal(problem(base),'');
  assert.equal(summarize(base).total,34575);
  assert.deepEqual(summarize(base).transfers.map(t=>t.amount),[18062,6512,10001]);
});

test('정산 확정 시 미확인 사비, 결제자 누락, 단가 누락, 중복 참석 방지',()=>{
  const bad={...base,costs:[{...base.costs[0],checked:false}]};
  assert.equal(summarize(bad).total,24574);
  for(const t of [bad,{...base,riders:[a,b]},{...base,riders:[a,b,a,c]},
    {...base,riders:[{...a,rate:0},b,c]},{...base,paid:['unknown']}]) assert.ok(problem(t));
  assert.equal(tripSchema.safeParse({...base,costs:[{...base.costs[0],amount:-1}]}).success,false);
});

test('균등 분담은 송금 후 1원도 남거나 사라지지 않음',()=>{
  for(let amount=1;amount<=101;amount++){
    const {rows,total,transfers}=summarize({...base,mode:'split',costs:[{...base.costs[0],amount}]});
    assert.equal(rows.reduce((sum,r)=>sum+r.share,0),total);
    for(const r of rows){
      const net=transfers.reduce((n,t)=>n+(r.id===t.to?t.amount:r.id===t.from?-t.amount:0),0);
      assert.equal(r.amount-net,r.share);
    }
  }
});

test('주소 인식과 과거 방문지 제외',()=>{
  assert.equal(region('서울특별시 용산구'),'서울');
  assert.equal(region('경기도 광주시'),'경기 광주');
  assert.equal(region('광주광역시 서구'),'광주');
  assert.equal(region('경기도 수원시 장안구'),'수원');
  const origins=['서울','부산'];
  const first=suggest(origins,[])[0];
  assert.ok(first);
  assert.ok(!suggest(origins,[first.city]).some(x=>x.city===first.city));
  assert.deepEqual(suggest([],[]),[]);
});

test('지역 목록 밖의 카카오 좌표와 직접 지정한 출발지를 함께 반영한다',()=>{
  const point = { lat: 36.94, lng: 127.69, label: '충북 음성군' };
  assert.equal(region(point.label), '');
  const mapped = suggest([point], []);
  assert.equal(mapped.length, 6);
  assert.ok(mapped.every(x => x.average === x.max && Number.isFinite(x.score)));
  const mixed = suggest([point, '부산'], [mapped[0].spot]);
  assert.ok(mixed.some(x => x.max > x.average));
  assert.ok(!mixed.some(x => x.city === mapped[0].city));
  assert.deepEqual(suggest([{ ...point, lat: NaN }, '없는 지역'], []), []);
});

test('출발지가 없으면 거리를 추정하지 않고 방문 이력을 제외한 전국 후보를 보여준다',()=>{
  const options = nationalSuggestions([]);
  assert.equal(new Set(options.map(x => x.city)).size, 6);
  assert.ok(options.every(x => !('average' in x) && !('max' in x)));
  const next = nationalSuggestions([options[0].city, options[1].spot]);
  assert.equal(next.length, 6);
  assert.ok(!next.some(x => x.city === options[0].city || x.spot === options[1].spot));
});
