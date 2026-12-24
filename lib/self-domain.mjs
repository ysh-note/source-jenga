// 자사 홈페이지(자화자찬) 판정. 놓치는 쪽을 택하고 오탐을 막는다.
// Node 전용 API 를 쓰지 않는다 (서버 빌드·브라우저 공용).
// 검증된 매핑(data/brand-domains.json)은 호출자가 읽어 curated 로 넘긴다.

// 등록 도메인 본체가 여기 있으면 매핑이 있어도 자사 홈페이지로 보지 않는다.
export const PLATFORM_LABELS = new Set([
  // 포털·검색·영상·SNS
  'naver', 'kakao', 'daum', 'google', 'youtube', 'youtu', 'bing', 'instagram', 'facebook', 'threads',
  'twitter', 'x', 'tiktok', 'reddit', 'linkedin', 'pinterest',
  // 블로그·호스팅·제작 도구
  'tistory', 'brunch', 'medium', 'wordpress', 'blogspot', 'blogger', 'github', 'notion', 'modoo', 'imweb',
  'wixsite', 'wix',
  // 쇼핑몰·예약·비교
  'coupang', '11st', 'gmarket', 'auction', 'ssg', 'lotteon', 'amazon', 'aliexpress', 'temu', 'musinsa',
  'oliveyoung', 'trip', 'tripadvisor', 'booking', 'agoda', 'yanolja', 'yeogi', 'banksalad',
  // 위키·커뮤니티·측정 서비스
  'namu', 'namuwiki', 'wikipedia', 'wikimedia', 'dcinside', 'fmkorea', 'clien', 'ppomppu', 'theqoo',
  'genrank',
]);

// 본체(apple 등)는 브랜드 홈페이지일 수 있어, 앱 장터는 호스트 전체로 제외한다.
export const PLATFORM_HOSTS = new Set(['apps.apple.com', 'play.google.com']);

// 브랜드명 일부만 겹칠 때 오탐을 내는 일반 단어.
const GENERIC_WORDS = new Set([
  'korea', 'korean', 'seoul', 'busan', 'hotel', 'card', 'cafe', 'shop', 'store', 'mall', 'food', 'home',
  'house', 'life', 'beauty', 'clinic', 'hospital', 'animal', 'wedding', 'music', 'piano', 'academy',
  'club', 'group', 'company', 'world', 'global', 'best', 'smart', 'good', 'king', 'plus', 'studio',
  'service', 'center', 'land', 'park', 'city', 'the',
]);

const SECOND_LEVEL = new Set(['co', 'or', 'ne', 'go', 're', 'pe', 'ac', 'com', 'net', 'org']);

export function normalizeDomain(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

/** 등록 도메인의 본체. kr.trip.com → trip, search.11st.co.kr → 11st */
export function domainLabel(domain) {
  const parts = normalizeDomain(domain).split('.').filter(Boolean);
  if (parts.length < 2) return '';
  const last = parts.length - 1;
  const hasSecondLevel = parts.length >= 3 && parts[last].length === 2 && SECOND_LEVEL.has(parts[last - 1]);
  return parts[hasSecondLevel ? last - 2 : last - 1];
}

const squash = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// 영문만으로 된 이름/slug 의 "앞에서부터 이어 붙인" 후보. 한글이 섞이면 쓰지 않는다
// (예: "seoul대학" 이 seoul 로 줄어드는 오탐 방지).
function leadingJoins(value) {
  const text = String(value ?? '').normalize('NFC').toLowerCase().replace(/-\d+$/, '');
  if (!text || /[^\x20-\x7e]/.test(text)) return [];
  const tokens = text.split(/[^a-z0-9]+/).filter(Boolean);
  return tokens.map((_, i) => tokens.slice(0, i + 1).join(''));
}

const NO = Object.freeze({ isSelfDomain: false, matchRule: null });

/**
 * @param {{name?: string, slug?: string, nameEn?: string}} brand
 * @param {string} domain
 * @param {Record<string, string[]>} [curated] 도메인 → 브랜드명/slug 목록
 * @returns {{isSelfDomain: boolean, matchRule: 'curated'|'exact_slug'|null}}
 */
export function judgeSelfDomain(brand, domain, curated = {}) {
  const host = normalizeDomain(domain);
  const label = domainLabel(host);
  if (!label || PLATFORM_HOSTS.has(host) || PLATFORM_LABELS.has(label)) return { ...NO };

  const ids = [brand?.name, brand?.slug, brand?.nameEn].filter(Boolean);
  const fold = (v) => String(v).normalize('NFC').toLowerCase().replace(/\s+/g, '');
  const wanted = new Set(ids.map(fold));
  for (const [mapped, names] of Object.entries(curated)) {
    const m = normalizeDomain(mapped);
    if (host !== m && !host.endsWith(`.${m}`)) continue;
    if (names.some((n) => wanted.has(fold(n)))) return { isSelfDomain: true, matchRule: 'curated' };
  }

  const body = squash(label);
  // 하이픈 도메인은 붙여서 비교한다. 4자 미만·일반 단어는 판정하지 않는다.
  if (body.length < 4 || GENERIC_WORDS.has(body) || /[^a-z0-9-]/.test(label)) return { ...NO };
  if (ids.some((id) => leadingJoins(id).includes(body))) return { isSelfDomain: true, matchRule: 'exact_slug' };
  return { ...NO };
}
