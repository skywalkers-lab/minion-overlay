# 실제 F1 게임에 적용하기 (Windows + OBS)

게임이 내보내는 공식 UDP 텔레메트리를 이 프로그램이 받아서, OBS 브라우저 소스로 방송 그래픽을 얹는 구조입니다.

```
F1 25 (게임) ──UDP 20777──▶ minion-overlay (npm start) ──http://localhost:8080──▶ OBS 브라우저 소스
                                                    └──▶ 운영 화면 /debug/ (모드·강조·라디오 조작)
```

## 1. 처음 한 번만 준비

1. **Node.js 22 LTS 이상** 설치: https://nodejs.org → LTS 설치 파일. 설치 후 새 터미널(PowerShell)에서 `node -v`가 v22 이상인지 확인.
2. **코드 받기** (둘 중 하나)
   - Git이 있으면:
     ```
     git clone https://github.com/skywalkers-lab/minion-overlay.git
     cd minion-overlay
     git checkout claude/project-thread-aidfov
     ```
   - Git이 없으면: GitHub 저장소 → 브랜치 `claude/project-thread-aidfov` 선택 → Code → Download ZIP → 압축 풀기.
   - PR #3이 main에 합쳐진 뒤에는 브랜치 전환 없이 main을 쓰면 됩니다.
3. **패키지 설치**: 폴더 안에서 `npm install`
4. **공식 서체·로고 가져오기** (개인용, 선택): `npm run assets -- "H:\F1_font_and_logos"`
   - `assets/local/`에 복사되고 git에는 올라가지 않습니다. 안 하면 무료 서체와 팀 색 칩으로 나옵니다.
5. **게임 없이 미리 확인**: `npm run mock -- --speed 2` 실행 → 브라우저로 http://localhost:8080/broadcast/?preview 열기.
   - 퀄리는 `npm run mock -- --quali`. 특정 장면은 `--from <초>`.

## 2. 게임 설정 (F1 25 → 설정 → 텔레메트리 설정)

| 항목 | 값 |
| --- | --- |
| UDP Telemetry | **On** |
| UDP Broadcast Mode | **Off** |
| UDP IP Address | 게임과 오버레이가 **같은 PC면 `127.0.0.1`**. 콘솔(PS5/Xbox)이나 다른 PC면 오버레이를 돌리는 PC의 IPv4 주소 (`ipconfig`로 확인, 예: 192.168.0.10) |
| UDP Port | **20777** |
| UDP Send Rate | **60Hz** 권장 (최소 20Hz). 높을수록 타이머·속도·순위 움직임이 부드러움 |
| UDP Format | **2026** (2026 Season Pack 포맷. 2025·2024 포맷은 지원 안 함) |
| Your Telemetry | 멀티플레이에서 다른 사람에게도 ERS 등을 보이려면 Public (Restricted면 상대 ERS가 0으로 옴) |

## 3. 레이스 때 실행

1. 오버레이 폴더에서 `npm start`
   - `[udp] listening on 0.0.0.0:20777`, `[http] broadcast: http://localhost:8080/broadcast/`가 나오면 정상.
   - 처음 실행 때 Windows 방화벽 창이 뜨면 **개인 네트워크 허용**. 콘솔에서 보내는 경우 이게 막히면 데이터가 안 들어옵니다.
2. 게임에서 세션에 들어가면 바로 그래픽이 나옵니다 (메뉴 화면에서는 데이터가 거의 없음).
3. 녹화도 같이 하려면 `npm run record -- --record race1.f1rec`
   - 나중에 `npm run replay -- race1.f1rec`로 그대로 다시 볼 수 있어요.
   - 이 파일을 보내 주시면 실제 게임 데이터로 타이밍을 더 맞출 수 있습니다.

## 4. OBS 설정

1. 장면에 **게임 캡처**(또는 디스플레이 캡처)를 먼저 넣습니다.
2. 그 위에 **소스 추가 → 브라우저**
   - URL: `http://localhost:8080/broadcast/`
   - 너비 1920, 높이 1080
   - **사용자 지정 프레임 레이트 사용 → 60**
   - "보이지 않을 때 소스 종료"와 "장면이 활성화될 때 브라우저 새로고침"은 **끄기**
   - 배경은 원래 투명이라 사용자 지정 CSS는 기본값 그대로 두면 됩니다.
3. OBS 출력도 1920x1080 · 60fps로 맞추면 실제 중계처럼 부드럽습니다.
4. 헤일로 HUD 위치를 바꾸려면 URL 뒤에 `?halo=960,560,1`(x, y, 배율)을 붙이세요.

## 5. 운영 화면 (레이스 중 조작)

- 브라우저에서 http://localhost:8080/debug/ 열기.
- OBS 안에서 쓰려면 **보기 → 도킹 → 사용자 지정 브라우저 도킹**에 같은 주소를 넣으면 OBS 옆에 붙습니다.
- 조작할 수 있는 것:
  - **타워 모드**: AUTO / INTERVAL / LEADER / 이름 / 타이어 등
  - **강조 드라이버**: 타워 흰 행, 라이브 스피드·헤일로 기준 차
  - **타워 표시**: 끄면 타워가 퇴장 애니메이션으로 내려가고, 켜면 다시 등장
  - **온보드**: 화면이 온보드 카메라일 때 켜면 헤일로 HUD가 부팅됩니다. 게임은 카메라 종류를 알려 주지 않아서 수동이에요.
  - **팀 라디오**: 드라이버를 고르고 인용문을 넣은 뒤 "띄우기". 게임에 무전 데이터가 없어서 수동이에요.

## 6. 자동으로 뜨는 그래픽

| 그래픽 | 언제 |
| --- | --- |
| 타이밍 타워, 상태 띠(황색기·SC·VSC·레드) | 항상 / 게임 이벤트 |
| 하단 랩 타이머, 섹터 플래그, 랩 결과 카드 | 퀄리·연습에서 플라잉 랩 |
| 라이브 스피드 | 기준 차가 풀 스로틀 280km/h 이상 1초 |
| NEW RACE LEADER | 레이스 2랩 이후 1위가 바뀌면 3초 뒤 |
| FIA 페널티 + 타워 `!` | 게임 페널티 이벤트 |
| FASTEST LAP | 게임 최고 랩 이벤트 |
| N LAPS TO GO / FINAL LAP | 남은 10·5·3·2랩, 마지막 랩 |
| BATTLE FOR 1ST + 하단 두 드라이버 카드 | 2위가 1초 안으로 3초 붙으면 |

## 7. 안 될 때

- **그래픽이 아무것도 안 나옴**:
  - `npm start` 창에 오류가 없는지 확인.
  - 게임 텔레메트리가 On인지, 포트가 20777인지, 포맷이 2026인지 확인.
  - 콘솔에서 보내는 경우 IP가 PC 주소인지, 방화벽이 허용됐는지 확인.
- **OBS에만 안 나옴**:
  - 브라우저로 같은 주소가 열리는지 확인.
  - OBS 브라우저 소스에서 "현재 페이지 새로고침".
- **움직임이 끊김**: 게임 Send Rate 60Hz, OBS 브라우저 소스 60fps, OBS 출력 60fps 확인.
- **포트를 바꾸고 싶음**: `npm start -- --udp-port 20778 --http-port 8081` (게임 포트도 같이 바꾸기).

## 8. 알려진 한계

- 실제 게임 UDP로는 아직 검증 전입니다. Mock 데이터와 명세 기준으로 만들었습니다. 첫 레이스 녹화 파일로 맞출 예정.
- 헤일로 HUD는 수동 토글, 팀 라디오는 수동 입력입니다.
- ERS·DEPLOY·RECHARGE 표시는 게임 값으로 추정한 값입니다.
