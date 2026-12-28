# ARCHITECTURE

6개 층으로 나뉘며, 데이터는 한 방향으로만 흐릅니다.

```
UDP 수신 → 파서 → 상태 → 로직 → ViewModel → 렌더러
src/udp    src/parser  src/state  src/logic  src/viewmodel  renderer/
```

| 층 | 위치 | 책임 |
| --- | --- | --- |
| UDP 수신 | `src/udp/receiver.ts` | 소켓에서 Buffer를 받아 넘김. 해석하지 않음 |
| 파서 | `src/parser/` | 스펙 구조체 → 타입 객체. 포맷(2026)·패킷 크기 검증, 미사용 패킷은 null |
| 상태 | `src/state/raceState.ts` | 패킷을 누적해 `RaceState` 유지. 세션 UID가 바뀌면 초기화 |
| 로직 | `src/logic/` | 정렬, 간격 계산, 상태 띠 우선순위, 모드 자동 전환, 표기 포맷 |
| ViewModel | `src/viewmodel/types.ts` | 렌더러가 그대로 그리는 순수 데이터(`OverlayVM`) |
| 렌더러 | `renderer/broadcast/`, `renderer/debug/` | VM을 그리기만 함. 계산 로직 없음. 방송용은 순위 변경 시 행 이동 애니메이션(FLIP)만 담당 |

`src/engine.ts`의 `OverlayEngine`이 상태·로직을 묶고, VM을 최대 15Hz로 내보냅니다.
`src/server/server.ts`가 정적 렌더러 파일과 WebSocket(`/ws`)을 제공합니다.

## 입력 경로

- 라이브: UDP (설정 `network.udpPort`, 기본 20777) → 엔진. 설정을 저장하면 서버가 `engine.receiver.setPort`로 바로 바꾼다
- 녹화: 라이브와 같으며 `.f1rec`에 같이 저장
- 재생: `.f1rec` → 엔진 (원래 타이밍, 배속 지원)
- Mock: `src/mock/scenario.ts`가 스펙 인코더(`src/mock/encode.ts`)로 실제 바이트를 만들어 엔진 또는 UDP로 보냄. 파서까지 같은 경로를 탐

## 렌더러 ↔ 서버 프로토콜

- 서버 → 클라이언트: `{ "type": "vm", "vm": OverlayVM }`
- 클라이언트 → 서버: `{ "type": "setTowerMode", "mode": "auto" | "interval" | ... }`, `{ "type": "highlight", "carIndex": number | null }`

## 받은 값과 추정값

스펙이 직접 주지 않는 값은 `source: 'estimated'`로 표시하고, 디버그 렌더러는 `*`를 붙입니다.
예: SessionHistory를 받기 전의 시작 타이어, 레드 플래그 해제 시점.

## 녹화 포맷 `.f1rec`

`"F1R1"` 매직 뒤에 패킷마다 `u32 경과 ms`, `u16 길이`, 원본 바이트 (리틀 엔디언).

## 로컬 에셋

`/assets/*` 요청은 `--assets` 폴더(기본 `assets/local/`)에서 읽습니다. 구조: `fonts/display-{regular,bold,wide,black}.(otf|ttf)`, `teams/<teamKey>.png`, `brand/logo.png`. `scripts/import-assets.ts`가 이 구조로 채웁니다.
