// The feed combines Gwangju districts and Jeonnam cities/counties under
// one prefix. Keep addr1 intact and use local short names for matching.
/** @param {string} value */
export function normalizeTourRegion(value) {
  return value.trim().replace(/^전남광주(?:통합특별시?)?(?=\s)/, '전남')
    .replace(/^전남\s+(?=(?:광산|동|서|남|북)구(?:\s|$))/, '광주 ');
}
