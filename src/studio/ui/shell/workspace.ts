/** 작업 화면 하나 (실시간·수동·스튜디오·챔피언십). 가려지면 타이머와 연결을 정리한다 */
export interface Workspace {
  readonly id: string;
  readonly el: HTMLElement;
  show(): void | Promise<void>;
  hide(): void | Promise<void>;
}
