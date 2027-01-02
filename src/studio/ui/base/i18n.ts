/**
 * 화면 글자: 한국어 / English. 설정 창과 같은 저장 값(minion-lang)을 쓴다.
 * 짧은 글자는 그 자리에서 L('한국어', 'English')로 둘 다 적는다. 서버와 공통 코드의 오류 문구는 한국어라 messages.ts가 바꾼다.
 */
import { toEnglish } from './messages.ts';

const KEY = 'minion-lang';
const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
export const lang: 'ko' | 'en' = saved === 'en' || saved === 'ko' ? saved : navigator.language.toLowerCase().startsWith('ko') ? 'ko' : 'en';

export const L = (ko: string, en: string): string => (lang === 'ko' ? ko : en);
/** { ko, en } 이름이 있는 것 (필드·그래픽·이벤트) */
export const nameOf = (x: { ko: string; en: string }): string => x[lang];
/** 공통 코드·서버가 돌려준 문구 */
export const M = (text: string): string => (lang === 'ko' ? text : toEnglish(text));

export function setLang(v: 'ko' | 'en'): void {
  if (v === lang) return;
  try { localStorage.setItem(KEY, v); } catch { /* 저장이 막힌 브라우저 */ }
  location.reload();
}

const collator = new Intl.Collator(lang);
export const byText = (a: string, b: string): number => collator.compare(a, b);
