# minion-overlay

EA F1 25 (2026 Season Pack) 공식 UDP 텔레메트리로 구동하는 방송용 오버레이입니다.
메모리 후킹·DLL 주입 없이 게임이 내보내는 UDP 데이터만 사용합니다.

현재 단계: **1단계 (타이밍 타워 뼈대)** — 기능 우선, 디자인은 이후 단계에서.

## 요구 사항

- Node.js 22 이상
- `npm install`

## 사용법

| 명령 | 설명 |
| --- | --- |
| `npm start` | 게임 UDP(기본 20777)를 받아 http://localhost:8080 에 오버레이 제공 |
| `npm run record -- --record race.f1rec` | 라이브 수신 + 패킷 녹화 |
| `npm run replay -- race.f1rec --speed 2` | 녹화 파일 재생 |
| `npm run mock -- --speed 5` | 가짜 레이스(포메이션→SC→피트→리타이어→황색기→체커) 재생 |
| `npm run mock -- --udp --speed 20` | Mock 패킷을 UDP로 쏴서 `npm start` 쪽 전체 경로 검증 |
| `npm test` / `npm run typecheck` | 테스트 / 타입 검사 |

공통 옵션: `--http-port 8080`, `--udp-port 20777`.

- `http://localhost:8080/broadcast/` : 방송용 렌더러 (1920x1080 기준, 배경 투명). OBS 브라우저 소스에 넣으세요. `?preview`를 붙이면 회색 배경으로 확인
- `http://localhost:8080/debug/` : 디버그 렌더러(타워 + 모드 버튼 + 하이라이트 + VM JSON). 모드 전환과 강조는 여기서 조작하면 방송 화면에도 반영

게임 설정: Telemetry Settings → UDP Telemetry On, UDP Format **2026**(기본값, 이전 포맷 2025·2024는 미지원), 포트 20777, 주파수 20Hz 이상 권장.

## 문서

- [ARCHITECTURE](docs/ARCHITECTURE.md) · [DECISIONS](docs/DECISIONS.md) · [ROADMAP](docs/ROADMAP.md)
- [PROGRESS](docs/PROGRESS.md) · [KNOWN_ISSUES](docs/KNOWN_ISSUES.md) · [TEST_PLAN](docs/TEST_PLAN.md) · [CHANGELOG](CHANGELOG.md)

UDP 스펙 PDF(`Data_Output_from_F1_25_2026_Season_Pack_Season_8.pdf`)는 저장소에 넣지 않습니다. 필요하면 `docs/spec/`에 두세요(.gitignore 처리됨).
