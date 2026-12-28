export const lpgUrl = 'https://www.opinet.co.kr/user/dopvsavsel/dopVsAvselSelect.do';

// Opinet's daily nationwide average is the last dated row before the change.
// Only accept automotive butane sold by the litre, never bottled LPG in 원/kg.
export function parseLpg(text: string) {
  const table = text.replace(/\s+/g, ' ').match(
    /자동차충전소 평균 판매가격 결과.{0,100}?기간 자동차부탄\s*\(원\s*\/\s*(?:ℓ|L|리터)\) (.{1,500}?) 전일대비/u,
  );
  const row = table?.[1].match(/(?:^| )((?:20)?\d{2})년\s*(\d{1,2})월\s*(\d{1,2})일 ((?:\d{3,4}|\d,\d{3})(?:\.\d{1,2})?)$/);
  if (!row) return;
  const year = Number(row[1]) + (row[1].length === 2 ? 2000 : 0);
  const month = Number(row[2]), day = Number(row[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return;
  const lpg = Number(row[4].replace(',', ''));
  if (lpg <= 300 || lpg >= 5000) return;
  return { lpg, lpgDate: year + '년' + month + '월' + day + '일' };
}
