# minion-overlay

EA F1 25 (2026 Season Pack) 공식 UDP 텔레메트리로 구동하는 방송용 오버레이입니다.
메모리 후킹·DLL 주입 없이 게임이 내보내는 UDP 데이터만 사용합니다.

현재 단계: **1단계 (타이밍 타워 뼈대)** — 기능 우선, 디자인은 이후 단계에서.

> **실제 게임에 적용하는 방법은 [docs/SETUP.md](docs/SETUP.md)** (게임 텔레메트리 설정, OBS 브라우저 소스, 운영 화면).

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
| `npm run mock -- --quali --speed 2` | 가짜 퀄리파잉(아웃랩→플라잉→인랩) 재생, 하단 랩 타이머 확인 |
| `npm run mock -- --udp --speed 20` | Mock 패킷을 UDP로 쏴서 `npm start` 쪽 전체 경로 검증 |
| `npm run ingame` | 게임 화면 위에 투명하게 겹치는 인게임 오버레이 (플레이어용, 게임은 테두리 없는 창 모드) |
| `npm test` / `npm run typecheck` | 테스트 / 타입 검사 |

공통 옵션: `--http-port 8080`, `--udp-port 20777` (주면 설정 창의 데이터 수신 포트보다 우선).

- `http://localhost:8080/broadcast/` : 방송용 렌더러 (1920x1080 기준, 배경 투명). OBS 브라우저 소스에 넣으세요. `?preview`를 붙이면 회색 배경으로 확인
- `http://localhost:8080/debug/` : 디버그 렌더러(타워 + 모드 버튼 + 하이라이트 + VM JSON). 모드 전환과 강조는 여기서 조작하면 방송 화면에도 반영

게임 설정: Telemetry Settings → UDP Telemetry On, UDP Format **2026**(기본값, 이전 포맷 2025·2024는 미지원), 포트 20777, 주파수 20Hz 이상 권장.

## 공식 서체·로고 (개인용, 선택)

공식 서체와 팀 로고는 저장소에 올리지 않습니다. 가지고 있는 폴더에서 한 번 가져오면 `assets/local/`(gitignore)에 복사되고, 렌더러가 자동으로 씁니다. 없으면 무료 서체(Titillium Web)와 팀 색 칩으로 표시됩니다.

```
npm run assets -- "H:\F1_font_and_logos"
```

- 서체: `Formula1 Display-Regular/Bold/Wide`, `Formula1-Display-Black` (otf/ttf), 순위 숫자용 `KH Interference` Light/Regular/Bold
- 팀 로고: `Team Logos/<팀 이름>.png` 폴더 정리본을 우선, 없으면 파일 이름에 `logo`와 팀 이름이 들어간 png (F2 폴더 제외)
- 방송 로고: `F1 Logo.png`, `FIA Logo.png`, 랩 타이머 계측 탭용 `Tag Heuer Logo.png`
- 다른 폴더를 바로 쓰려면 `npm start -- --assets <폴더>` (폴더 안 구조는 `fonts/`, `teams/`, `brand/`)

## 부드러운 화면

- 게임 텔레메트리 Send Rate 60Hz, OBS 브라우저 소스 1920x1080 · 60fps 권장
- 애니메이션 타이밍은 실제 중계 60fps 클립을 프레임 단위로 잰 값입니다 (순위 교체 약 0.34초 = 20f)

## 문서

- [ARCHITECTURE](docs/ARCHITECTURE.md) · [DECISIONS](docs/DECISIONS.md) · [ROADMAP](docs/ROADMAP.md)
- [PROGRESS](docs/PROGRESS.md) · [KNOWN_ISSUES](docs/KNOWN_ISSUES.md) · [TEST_PLAN](docs/TEST_PLAN.md) · [CHANGELOG](CHANGELOG.md)

UDP 스펙 PDF(`Data_Output_from_F1_25_2026_Season_Pack_Season_8.pdf`)는 저장소에 넣지 않습니다. 필요하면 `docs/spec/`에 두세요(.gitignore 처리됨).
