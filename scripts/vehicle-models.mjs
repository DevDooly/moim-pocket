// KEA records identify the reporting manufacturer, which can represent several
// brands. Keep the original model description for the final trim selection.
const brands = new Map(Object.entries({
  '북경현대기차유한공사': '현대', 케이지모빌리티: 'KGM', 쌍용: 'KGM', 쌍용자동차: 'KGM',
  르노코리아자동차: '르노코리아', 르노삼성자동차: '르노코리아', 르노삼성: '르노코리아',
  '테슬라코리아 유한회사': '테슬라', 테슬라코리아: '테슬라',
  'ASTON MARTIN LAGONDA LIMITED': '애스턴마틴', Lotus: '로터스', MINI: '미니',
  'McLaren Automotive Limited': '맥라렌', 'INEOS Automotive': '이네오스',
  'Brilliance Shineray': '브릴리언스 신위안', 'DongfengLiuzhou Motor': '둥펑 류저우',
  'Liaoning Lingyuan Linghe': '링허', 'Shanxi Victory Automobile Manufacturing Co., LTD': '산시 빅토리',
  'Luqi Intellgent Technology Co Ltd': '루치', 'Newgonow Auto co.Ltd': '뉴고나우',
  'Xiamen King Long United Automotive Industry Co., Ltd.': '킹롱',
  '지리쓰촨상용차 유한회사': '지리쓰촨상용차',
}));

// Korean names for model lines reported in English, including mixed spellings.
const models = new Map(Object.entries({
  펠리세이드: '팰리세이드', MUSSO: '무쏘', 콜레오스: '그랑 콜레오스',
  ARKANA: '아르카나', MASTER: '마스터', SCENIC: '세닉', FILANTE: '필랑트',
  CAMARO: '카마로', COLORADO: '콜로라도', EQUINOX: '이쿼녹스', TAHOE: '타호',
  TRAVERSE: '트래버스', ESCALADE: '에스컬레이드', LYRIQ: '리릭', SIERRA: '시에라',
  ALPHARD: '알파드', CROWN: '크라운', CAMRY: '캠리', HIGHLANDER: '하이랜더',
  PRIUS: '프리우스', SIENNA: '시에나', LEAF: '리프', MAXIMA: '맥시마', ALTIMA: '알티마',
  ACCORD: '어코드', ODYSSEY: '오딧세이', PILOT: '파일럿',
  EXPEDITION: '익스페디션', EXPLORER: '익스플로러', BRONCO: '브롱코', MUSTANG: '머스탱',
  RANGER: '레인저', AVIATOR: '에비에이터', CORSAIR: '코세어', NAUTILUS: '노틸러스', NAVIGATOR: '내비게이터',
  ARTEON: '아테온', ATLAS: '아틀라스', GOLF: '골프', JETTA: '제타', TIGUAN: '티구안', TOUAREG: '투아렉',
  GRECALE: '그레칼레', GRANCABRIO: '그란카브리오', GRANTURISMO: '그란투리스모',
  BENTAYGA: '벤테이가', CONTINENTAL: '컨티넨탈', FLYING: '플라잉스퍼',
  GHOST: '고스트', PHANTOM: '팬텀', SPECTRE: '스펙터', CULLINAN: '컬리넌',
  ELETRE: '엘레트라', EMEYA: '에메야', EMIRA: '에미라', VANTAGE: '밴티지',
  HURACAN: '우라칸', URUS: '우루스', REVUELTO: '레부엘토', TEMERARIO: '테메라리오',
  ROMA: '로마', PORTOFINO: '포르토피노', ARTURA: '아투라',
  ATTO3: '아토 3', DOLPHIN: '돌핀', SEAL: '씰', MASADA: '마사다',
}));

function line(text) {
  const first = text.trim().split(/[\s(_]/)[0];
  return models.get(first.toUpperCase()) ?? first;
}

export function vehicleFamily(company, name) {
  const maker = company.replace(/주식회사|\(주\)|㈜/g, '').trim();
  const brand = brands.get(maker) ?? maker;
  const text = name.replace(/\s+/g, ' ').trim();
  const model = line(text);
  const pair = (family) => [brand, family || model || text];

  switch (brand) {
    case '현대':
    case '기아': {
      if (/^GV?\d{2}$/.test(model)) return ['제네시스', model];
      if (/스타리아|STARIA/i.test(text)) return ['현대', '스타리아'];
      if (/^그랜드 ?스타렉스/.test(text)) return pair('그랜드 스타렉스');
      if (/^포터/.test(text)) return pair('포터');
      const ioniq = text.match(/^아이오닉 ?(\d)(?=[ (]|$)/);
      if (ioniq) return pair('아이오닉 ' + ioniq[1]);
      if (/^엠티알ST1/.test(text)) return pair('ST1');
      if (/\(PV5\)/.test(text)) return pair('PV5');
      break;
    }
    case 'KGM':
      if (/^G4 렉스턴/.test(text)) return pair('렉스턴');
      if (/^렉스턴 ?스포츠/.test(text)) return pair('렉스턴 스포츠');
      break;
    case '벤츠': {
      const bare = text.replace(/^(?:(?:Mercedes|Mercedces)(?:[ -](?:Benz|AMG|Maybach))?|벤츠) */i, '');
      const series = bare.match(/^[a-z]+/i)?.[0].toUpperCase();
      if (series === 'GT') return pair('AMG GT');
      if (series === 'EQE' || series === 'EQS') return pair(series + (/SUV/i.test(bare) ? ' SUV' : ''));
      return pair(series?.length === 1 ? series + '클래스' : series);
    }
    case 'BMW': {
      const bare = text.replace(/^BMW */i, '');
      const series = bare.match(/^M?([1-8])\d{2}/i);
      return pair(series ? series[1] + '시리즈' : line(bare));
    }
    case '테슬라': {
      const series = text.match(/^(?:Model|모델) ?([S3XY])/i);
      return pair(series ? '모델 ' + series[1].toUpperCase() : model);
    }
    case '아우디':
      if (/e-tron GT/i.test(text)) return pair('e-tron GT');
      if (model === 'RS') return pair(text.split(' ').slice(0, 2).join(' '));
      break;
    case '볼보':
      return pair(text.replace(/^볼보 /, '').match(/^[A-Z]+\d{2}/)?.[0]);
    case '미니':
      if (/Countryman/i.test(text)) return pair('컨트리맨');
      if (/Clubman/i.test(text)) return pair('클럽맨');
      if (/Aceman/i.test(text)) return pair('에이스맨');
      if (/Cooper/i.test(text)) return pair('쿠퍼');
      break;
    case '토요타':
      if (/^렉서스 /.test(text)) return ['렉서스', text.split(' ')[1].replace(/\d.*/, '')];
      if (/^GR Supra/i.test(text)) return pair('GR 수프라');
      return pair(line(text.replace(/^토요타 /, '')));
    case '닛산':
      if (/^(?:INFINITI|인피니티) /i.test(text)) return ['인피니티', line(text.split(' ')[1])];
      break;
    case 'GM':
    case '한국지엠': {
      if (/^(?:캐딜락|Cadillac)/i.test(text)) return ['캐딜락', line(text.replace(/^(?:캐딜락|Cadillac) */i, '')).replace(/-V$/, '')];
      if (/^(?:GMC|지엠씨) /i.test(text)) return ['GMC', line(text.split(' ')[1])];
      const truck = text.match(/^(라보|다마스)/);
      if (truck) return ['한국지엠', truck[1]];
      if (text.startsWith('파워프라자 라보')) return ['파워프라자', '라보 EV'];
      const bare = text.replace(/^CHEVROLET /i, '');
      if (/^BOLT /i.test(bare)) return ['쉐보레', '볼트 ' + bare.split(' ')[1]];
      return ['쉐보레', line(bare)];
    }
    case '포드':
      if (/^Lincoln /i.test(text)) return ['링컨', line(text.split(' ')[1])];
      break;
    case '크라이슬러':
      if (/^(?:짚|지프) /.test(text)) return ['지프', text.includes('그랜드 체로키') ? '그랜드 체로키' : line(text.split(' ')[1])];
      break;
    case '랜드로버':
      return pair(text.replace(/^더 뉴 /, '').match(/^(?:레인지로버|디스커버리|디펜더)(?: (?:스포츠|벨라|이보크))?/)?.[0]);
    case 'PSA Automobiles':
      if (model.startsWith('DS')) return ['DS', model];
      return ['푸조', line(text.replace(/^Peugeot (?:New )?/i, '')).replace(/^e-?(\d)/, '$1').replace(/SW$/, '')];
    case '롤스로이스':
      return pair(line(text.replace(/^Rolls[- ]Royce (?:Black Badge )?/i, '')));
    case '마세라티':
    case '페라리':
    case '이네오스':
      return pair(line(text.replace(/^(?:Maserati|마세라티|페라리|이네오스) /i, '')));
    case '애스턴마틴':
      if (/^DBX/.test(model)) return pair('DBX');
      break;
    case '폴스타':
      return pair(text.replace(/^Polestar (\d+).*/i, '폴스타 $1'));
    case 'BYD':
      if (text.startsWith('BYD SEALION ')) return pair('씨라이언 ' + text.split(' ')[2]);
      return pair(line(text.replace(/^BYD /i, '')));
    case '루트17':
      if (/^(?:다니고|Danigo)/i.test(text)) return pair('다니고');
      break;
    case '파워프라자':
      if (text.includes('봉고')) return pair('봉고 EV');
      break;
    case '파워테크닉스':
      if (text.startsWith('EV SAVER')) return pair('EV 세이버');
      break;
    case '제인모터스':
      if (text.includes('칼마토')) return pair('칼마토');
      break;
    case '케이모터':
      if (text.startsWith('MG ')) return ['MG', text.split(' ')[1]];
      break;
    case '투데이션샤인':
      if (text.startsWith('마이브 ')) return ['마이브', text.split(' ')[1]];
      break;
  }
  if (model === 'CEVO-C') return ['쎄보모빌리티', '쎄보 C'];
  return pair(model);
}
