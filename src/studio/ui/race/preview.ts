/** 방송 화면을 그대로 작게 보는 칸 (1920×1080을 줄여 그린다). 오버레이 주소를 그대로 열어서 OBS에 나가는 것과 같다 */
import { h } from '../base/dom.ts';

export class BroadcastPreview {
  readonly el: HTMLElement;
  private readonly frame = h('iframe', { title: 'overlay', width: 1920, height: 1080, tabindex: -1 });
  private readonly view: ResizeObserver;
  private on = false;
  constructor() {
    const box = h('div', { class: 'pv-box' }, this.frame);
    this.el = h('div', { class: 'pv' }, box);
    this.view = new ResizeObserver(() => { const w = Math.min(this.el.clientWidth, (this.el.clientHeight * 16) / 9); box.style.width = `${w}px`; box.style.height = `${(w * 9) / 16}px`; this.frame.style.transform = `scale(${w / 1920})`; });
  }
  show(): void { if (this.on) return; this.on = true; this.frame.src = '/broadcast/'; this.view.observe(this.el); }
  /** 가려지면 페이지를 내려 타이머와 연결을 없앤다 */
  hide(): void { this.on = false; this.view.disconnect(); this.frame.src = 'about:blank'; }
}
