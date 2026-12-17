// 설정 앱 언어 (사용자 2026-12-12: 한국어 / English 선택). 화면에 붙는 한국어 글자를 그대로 찾아 영어로 바꾼다.
// 코드 곳곳의 문장을 건드리지 않도록, 문서에 글자가 붙을 때마다(MutationObserver) 사전에서 찾아 바꾼다.
(() => {
  const KEY = 'minion-lang';
  const saved = localStorage.getItem(KEY);
  const lang = saved === 'en' || saved === 'ko' ? saved : (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
  const EN = {
    'MINION Overlay 설정': 'MINION Overlay Settings',
    '로고·사진·글꼴과 그래픽 동작을 정합니다. 바꾸는 즉시 저장되고, 실행 중인 오버레이에 바로 반영됩니다.': 'Set logos, photos, fonts and how the graphics behave. Changes are saved immediately and applied to the running overlay.',
    '기본': 'Basics', '일반': 'General', '배치': 'Layout', '세션별 그래픽': 'Graphics per session', '그래픽': 'Graphics',
    '순위표': 'Timing tower', '랩 타이머': 'Lap timer', '피트박스 타이머': 'Pit stop timer', '알림 배너': 'Banners',
    '텔레메트리 HUD': 'Telemetry HUD', '배틀 카드': 'Battle cards', '트랙맵': 'Track map', '팀 라디오': 'Team radio', '정보 카드': 'Info cards',
    '에셋': 'Assets', '브랜드 로고·글자': 'Brand logos & text', '팀 로고·색': 'Team logos & colours', '드라이버 사진': 'Driver photos', '글꼴': 'Fonts',
    '도구': 'Tools', '다른 기기에서 보기': 'View on other devices', '진단 정보': 'Diagnostics', '에셋 묶음 (백업·옮기기)': 'Asset pack (backup / move)', '묶음 파일로 내보내기': 'Export as a pack file',
    '지금 넣어 둔 로고·사진·글꼴·헤일로 디자인과 설정(배치, 옵션, 팀 색)을 zip 파일 하나로 저장합니다. 새로 설치하거나 다른 PC로 옮길 때 이 파일 하나만 가져오면 됩니다. 공식 에셋이 들어 있으니 남에게 공유하지 마세요.': 'Saves all logos, photos, fonts, halo designs and settings (layout, options, team colours) into one zip file. After a reinstall or on another PC, import just this file. It contains official assets, so do not share it.',
    '묶음 파일 저장…': 'Save pack file…', '묶음 파일 가져오기': 'Import a pack file', '배틀 그래픽 빈도': 'Battle graphics frequency', '빈도': 'Frequency', '초': 's',
    '타워의 BATTLE FOR 표시와 아래쪽 배틀 카드를 얼마나 자주 띄울지 정합니다. 배틀이 감지돼도 바로 띄우지 않고, 최대 표시 시간과 쿨타임을 지켜 다른 드라이버들의 간격을 볼 시간을 남깁니다. 선두 배틀, 마지막 2랩, 추월 직후는 쿨타임을 건너뛸 수 있습니다.': 'How often the tower BATTLE FOR mode and the bottom battle cards appear. A detected battle is not shown right away: maximum display time and cooldowns leave time to read the other drivers\' gaps. Lead battles, the last 2 laps and fresh overtakes may skip the cooldown.',
    'OFF: 배틀 그래픽 끄기': 'OFF: no battle graphics', 'LOW: 타워 간격 읽기 우선': 'LOW: tower gaps first', 'NORMAL: 균형 (기본)': 'NORMAL: balanced (default)', 'HIGH: 예전처럼 배틀이 이어지는 동안 계속': 'HIGH: as before, for as long as the battle lasts', 'CUSTOM: 직접 정하기': 'CUSTOM: set your own',
    '표시 모드': 'Display mode', '모드': 'Mode', '연습 세션 노출': 'Practice exposure', '예선 세션 노출': 'Qualifying exposure',
    '방송 모드는 화면에 비추는 차(관전 차, 관전이 아니면 내 차)의 의미 있는 랩만 띄웁니다: 런의 첫 시도, 개인·세션 최고 페이스, 보라 섹터, 탈락권, 세션 막판. 롱런·아웃 랩·인 랩은 띄우지 않고, 관전 대상이 바뀌면 이전 차 시계를 바로 내립니다. 운영 화면(/debug/)에서 강조한 차는 바로 뜹니다.': 'Broadcast mode only shows meaningful laps of the car on screen (the spectated car, or your car when not spectating): first attempt of a run, PB or session-best pace, purple sectors, elimination zone, end of session. Long runs, out laps and in laps are skipped, and the old timer leaves at once when the camera switches. A car highlighted in the operator page (/debug/) is shown right away.',
    'BROADCAST: 방송처럼 (기본)': 'BROADCAST: like TV (default)', 'CONSERVATIVE: 아주 중요한 랩만': 'CONSERVATIVE: only very important laps', 'FREQUENT: 예전처럼 플라잉 랩 차를 3칸까지': 'FREQUENT: as before, up to 3 cars on flying laps', 'PLAYER HUD: 내 차를 매 랩': 'PLAYER HUD: my car every lap', 'MANUAL: 운영자가 강조한 차만': 'MANUAL: only the car the operator highlights', 'OFF: 자동 표시 끄기': 'OFF: no automatic timers',
    '이 세션에서 랩 타이머 사용': 'Use lap timers in this session', '같은 드라이버 쿨타임': 'Same driver cooldown', '최소 비움 시간': 'Minimum hidden time', '최종 기록 유지': 'Result hold', '무효 랩 표시 후 퇴장': 'Invalid lap hold before exit', '관전 전환 시 퇴장 시간': 'Exit time on camera switch', '중요 랩은 쿨타임 무시': 'Important laps skip cooldowns', '아웃 랩 시계 (플레이어 HUD)': 'Out lap timer (player HUD)', '인 랩 시계 (플레이어 HUD)': 'In lap timer (player HUD)', '롱런 랩도 후보': 'Consider long-run laps', '운영자 강조는 바로 표시': 'Operator highlight shows at once',
    '배틀 감지 간격': 'Battle detection gap', '감지 유지 시간': 'Detection hold', '배틀 종료 간격': 'Battle exit gap', '종료 유지 시간': 'Exit hold', '타워 배틀 최대 표시 (0 = 끝날 때까지)': 'Tower battle max display (0 = until it ends)', '전체 쿨타임': 'Global cooldown', '같은 배틀 쿨타임': 'Same battle cooldown', '배터리 카드 최대 표시': 'Battery card max display', '배터리 카드 같은 쌍 쿨타임': 'Battery card same pair cooldown', '묶음 파일 고르기…': 'Choose pack file…',
    '내보낸 zip 파일을 고르면 안의 파일을 모두 제자리에 넣고 설정도 그대로 적용합니다. 같은 이름의 파일은 바뀌고, 묶음에 없는 파일은 그대로 남습니다. zip 파일을 이 창에 끌어다 놓아도 됩니다. 압축을 풀 필요는 없습니다.': 'Pick an exported zip: every file goes back to its place and the settings are applied. Files with the same name are replaced; files not in the pack stay. You can also drag the zip onto this window. No need to unzip it.', '묶음 파일을 적용하는 중…': 'Applying pack…',
    '가져오는 중…': 'Importing…', '가져오지 못했습니다': 'Import failed', '묶음 파일을 적용했습니다.': 'Pack applied.', '미리보기': 'Preview',
    '없음 (기본값 사용)': 'None (using default)', '파일 선택': 'Choose file', '기본으로': 'Reset', '끌어다 놓아도 됩니다': 'or drag and drop',
    '올리지 못했습니다': 'Upload failed', '저장했습니다. 오버레이에 바로 반영됩니다.': 'Saved. Applied to the overlay right away.',
    '되돌리지 못했습니다': 'Could not reset', '기본값으로 되돌렸습니다.': 'Reset to default.', '저장하지 못했습니다': 'Could not save', '저장했습니다.': 'Saved.',
    '앱 업데이트': 'App update',
    '새 버전이 GitHub에 올라오면 자동으로 받아 두었다가 앱을 닫을 때 바꿔 끼웁니다. 바로 적용하려면 "지금 업데이트"를 누르세요. 에셋·설정은 그대로 남습니다.': 'When a new version is published on GitHub it is downloaded automatically and swapped in when you close the app. Press "Update now" to apply it right away. Your assets and settings are kept.',
    '지금 확인': 'Check now', '지금 업데이트 (다시 시작)': 'Update now (restart)', '확인 중…': 'Checking…',
    '업데이트 적용 중… 잠시 뒤 다시 열립니다': 'Applying update… the app will reopen shortly',
    '표시·위치·크기': 'Visibility, position, size',
    '끄면 이 그래픽은 오버레이에 나오지 않습니다. 위치는 1920×1080 화면 기준 픽셀만큼 옮기고, 크기는 배율입니다. "배치" 메뉴에서 끌어서 옮길 수도 있습니다.': 'Turned off, this graphic is not shown. Position moves it by pixels on a 1920×1080 screen and size is a scale factor. You can also drag it on the "Layout" page.',
    '원래대로': 'Reset', '표시': 'Show', '크기': 'Size',
    '어느 세션에서 띄울지': 'Which sessions show each graphic',
    '런다운 (진행표)': 'Rundown', '런다운 (방송 진행표)': 'Rundown (broadcast schedule)',
    '정해진 때에 그래픽을 자동으로 띄웁니다. 각 항목은 세션마다 한 번, 그 순간을 지날 때만 나옵니다 (중간에 켜면 이미 지난 항목은 건너뜁니다). 운영자가 최근 1분 안에 손으로 켜거나 끈 그래픽은 런다운이 건드리지 않습니다. 남은 시간 알림(N MINUTES TO GO)은 실제 중계 실측이 없어 LAPS TO GO 모양을 빌린 것입니다.': 'Shows graphics automatically at set moments. Each entry fires once per session, only when that moment passes (entries already passed when you join are skipped). Graphics the operator toggled by hand in the last minute are left alone. The time notice (N MINUTES TO GO) has no broadcast reference, so it borrows the LAPS TO GO look.',
    '트래커 배경': 'Tracker backgrounds', '트래커 화면 열기': 'Open tracker page', '지도 맞추기 (맞춤 모드)': 'Align map (calibrate)', '/tracker/ 전체 화면': '/tracker/ full screen',
    '서킷 배경 그림 위에 순위표와 차 위치를 보여 주는 전체 화면 페이지입니다 (OBS 브라우저 소스: http://localhost:8080/tracker/). 그림이 없으면 우리 트랙 선으로 그립니다. 그림을 넣었으면 맞춤 모드에서 지도를 끌어 그림의 트랙에 맞춘 뒤 저장하세요: 끌기 = 옮기기, 휠 = 크기, Shift+휠 = 회전.': 'A full-screen page with the timing tower and car positions over a circuit background (OBS browser source: http://localhost:8080/tracker/). Without a background it draws our own track line. After adding a background, open calibrate mode, drag the map onto the drawn track and save: drag = move, wheel = size, Shift+wheel = rotate.',
    '/tracker/ 전체 화면 페이지의 서킷 배경 그림 (2560×1440 또는 1920×1080 PNG). 폴더에서 가져오기로 Backgrounds 폴더를 고르면 이름대로 한 번에 들어갑니다. 지도 맞춤은 /tracker/?calibrate=1 에서.': 'Circuit backgrounds for the /tracker/ page (2560×1440 or 1920×1080 PNG). Import from folder with the Backgrounds folder to add them all by name. Align the map at /tracker/?calibrate=1.',
    '켬': 'On', '언제': 'When', '값': 'Value', '유지 (초)': 'Hold (s)', '삭제': 'Delete', '항목 추가': 'Add entry', '최대 40개입니다': 'Up to 40 entries',
    '남은 시간·랩 알림': 'Time / laps notice', '세션 정보 띠': 'Session info strip', '순위표 모드 바꾸기': 'Switch tower mode',
    '세션 시작 뒤 (초)': 'After session start (s)', '선두 랩 (n랩째 시작)': 'Leader starts lap n', '남은 랩': 'Laps left', '지난 시간 (분)': 'Elapsed (min)', '남은 시간 (분)': 'Remaining (min)',
    '진행 상황(방금 나온 항목, 다음 항목)은 도구 > 진단 정보의 rundown 에서 볼 수 있습니다.': 'Progress (last fired, next entries) is under Tools > Diagnostics, rundown.',
    '체크한 세션에서만 그 그래픽이 나옵니다. 기본값은 실제 중계 기준입니다: 랩 타이머·결과 카드·섹터 그래픽은 연습·예선, 배틀 카드·피트 타이머·LAPS TO GO는 레이스. 바꾸면 바로 적용됩니다.': 'A graphic only appears in the ticked sessions. Defaults follow the real broadcast: lap timer, result card and sector graphics in practice and qualifying; battle cards, pit timer and LAPS TO GO in the race. Changes apply immediately.',
    '연습': 'Practice', '예선': 'Qualifying', '레이스': 'Race', '기본값': 'Default',
    '오버레이 실행': 'Run overlay', '오버레이 시작': 'Start overlay', '숨기기 / 보이기': 'Hide / show', '실행 중 (보이는 중)': 'Running (visible)', '실행 중 (숨김)': 'Running (hidden)',
    '꺼짐': 'Off', '오버레이 끄기': 'Stop overlay', '켜는 중…': 'Starting…',
    '게임 화면 위에 투명한 오버레이 창을 띄웁니다. 클릭은 게임으로 통과합니다. 게임은 "테두리 없는 창" 모드여야 보입니다.': 'Opens a transparent overlay window on top of the game. Clicks pass through to the game. The game must run in "borderless window" mode.',
    '브라우저에서 연 설정 화면입니다. 게임 위 오버레이 창은 데스크톱 앱(MINION Overlay.exe 또는 npm run app)에서 켤 수 있습니다. OBS에는 아래 주소를 브라우저 소스로 넣으세요.': 'This is the settings page opened in a browser. The in-game overlay window is started from the desktop app (MINION Overlay.exe or npm run app). For OBS, add the address below as a browser source.',
    '비추는 차 위주': 'Focus on the shown car',
    'UDP 전달 (다른 프로그램과 같이 쓰기)': 'UDP forward (share with other apps)',
    '게임은 텔레메트리를 한 곳으로만 보냅니다. 켜면 오버레이가 받은 패킷을 그대로 아래 주소로 다시 보냅니다 (예: SimHub는 게임 설정과 다른 포트 20778로 받게 하고 여기에 127.0.0.1:20778). 쉼표로 최대 4곳. 패킷은 바꾸지 않습니다.': 'The game sends telemetry to one address only. When on, the overlay re-sends every packet unchanged to the addresses below (e.g. set SimHub to listen on 20778 and enter 127.0.0.1:20778). Up to 4, comma separated. Packets are not modified.',
    '보낼 주소': 'Send to',
    '드라이버 이름 표': 'Driver name table',
    '드라이버 이름·번호·약자 표': 'Driver names, numbers and codes',
    '리그·온라인에서 게임 이름(게이머태그)을 중계 이름으로 바꿉니다. 순위표 약자, 카드 이름, 드라이버 사진(성 이름 파일)이 모두 이 이름을 씁니다. 게임 이름 칸에 #33처럼 쓰면 게임 차량 번호로 맞춥니다. 비운 칸은 게임 값을 그대로 씁니다.': 'For leagues and online: replaces in-game names (gamertags) with broadcast names. Tower codes, card names and driver photos (surname file) all use this name. Write #33 in the game name to match by the in-game car number. Empty cells keep the game value.',
    '게임 이름': 'Game name',
    '중계 이름 (성은 마지막 단어)': 'Broadcast name (last word = surname)',
    '약자': 'Code',
    '지금 게임 참가자 채우기': 'Fill from current game',
    '게임에서 받은 참가자가 없습니다': 'No participants received from the game',
    '최대 60명입니다': 'Up to 60 drivers',
    'CSV 가져오기': 'Import CSV',
    '머리글이 있으면 열 이름으로 찾습니다 (match·gamertag·게임 / name·이름 / code·약자 / number·번호). 머리글이 없으면 게임 이름, 중계 이름, 약자, 번호 순서입니다. 가져오면 표 전체가 바뀝니다.': 'With a header row, columns are found by name (match/gamertag, name, code/abbr, number). Without one the order is game name, broadcast name, code, number. Importing replaces the whole table.',
    '읽지 못했습니다': 'Could not read the file',
    '관전 중인 차(1인칭이면 내 차)와 관련된 것만 아래쪽에 띄웁니다: 배틀은 그 차가 낀 쌍만, 피트 타이머는 그 차만, 랩 타이머는 그 차가 플라잉 랩이면 다른 차를 새로 띄우지 않고, 퀄리 결과 카드는 그 차와 1위만.': 'Bottom graphics only about the spectated car (your car in first person): battles that include it, its lap timer is not replaced during a flying lap, and qualifying result cards only for it and P1.',
    '켜기': 'On', '단축키 (오버레이 창이 켜져 있을 때, 게임 중에도 동작)': 'Shortcuts (while the overlay window is running, also in game)',
    '오버레이 보이기/숨기기': 'Show/hide overlay', '순위표 보이기/숨기기': 'Show/hide tower', '온보드(헤일로) 켜기/끄기': 'Onboard (halo) on/off', '온보드 계기 바꾸기': 'Switch onboard gauge',
    '피트 창 카드': 'Pit window card', '트랙 지도': 'Track map', '섹터 최고 기록': 'Fastest sectors', '스피드 트랩': 'Speed trap', '세션 정보': 'Session info',
    '에셋 폴더': 'Assets folder', '올린 로고·사진·글꼴과 설정은 이 폴더에 저장됩니다. 저장소(GitHub)에는 올라가지 않습니다.': 'Uploaded logos, photos, fonts and settings are stored in this folder. They are never uploaded to the repository (GitHub).',
    '폴더 열기': 'Open folder', '폴더에서 한 번에 가져오기': 'Import a whole folder',
    "공식 서체·로고·사진을 모아 둔 폴더를 고르면 이름을 보고 알맞은 칸에 넣습니다 (예: 'F1 Logo.png', 'FIA Logo.png', 'Team Logos/Ferrari.png', 'Photos/George Russell.png', 'Fonts/Formula1-Display-Bold.otf'). 같은 칸에 있던 파일은 바뀝니다. 에셋 묶음 zip 파일 경로나 그 zip을 푼 폴더를 넣어도 됩니다.": "Pick the folder with your official fonts, logos and photos and each file is placed in the matching slot by name (e.g. 'F1 Logo.png', 'FIA Logo.png', 'Team Logos/Ferrari.png', 'Photos/George Russell.png', 'Fonts/Formula1-Display-Bold.otf'). Files already in a slot are replaced. You can also enter an asset pack zip path or the folder it was unzipped to.",
    '가져오기': 'Import', '가져오는 중…': 'Importing…', '가져오지 못했습니다': 'Import failed', '폴더 고르기…': 'Choose folder…',
    '타워 머리 글자': 'Tower header text', 'F1 로고 옆 두 줄과, 방송 로고 그림이 없을 때 대신 쓰는 글자 로고입니다.': 'The two lines next to the F1 logo, and the text logo used when there is no broadcast logo image.',
    '로고 옆 첫 줄': 'First line next to logo', '로고 옆 둘째 줄': 'Second line next to logo', '™ 표시': 'Show ™', '글자 로고 (그림 없을 때)': 'Text logo (without image)', '글자 로고 아래 줄': 'Text logo second line',
    '팀 색': 'Team colours', '타워 칩, 카드 줄, 이름 색 등에 쓰입니다. 바꾸면 오버레이가 한 번 새로 고쳐집니다.': 'Used for tower chips, card stripes, name colours and more. The overlay reloads once when changed.',
    '성 (예: TSUNODA)': 'Surname (e.g. TSUNODA)', '새 드라이버 사진 올리기': 'Upload new driver photo', '성을 영문으로 적어 주세요': 'Please enter the surname in English letters',
    '사진 자르기': 'Photo crop', '리더 배너·카드에서 사진을 상반신 위주로 얼마나 자를지 정합니다. 작을수록 얼굴이 크게 나옵니다 (기본 0.9). 바꾸면 오버레이가 한 번 새로 고쳐집니다.': 'How tightly photos are cropped to the upper body in the leader banner and cards. Smaller shows a bigger face (default 0.9). The overlay reloads once when changed.',
    '상반신 비율': 'Upper body ratio', '끌어서 옮기기': 'Drag to move',
    '상자를 끌면 그 그래픽 묶음이 옮겨집니다. 화면 가운데나 다른 그래픽의 가장자리·가운데 가까이 가면 자석처럼 붙고 노란 안내선이 보입니다 (Alt를 누른 채 끌면 자유롭게). 휠을 굴리면 크기가 바뀝니다. 바로 저장되고 실행 중인 오버레이에도 곧바로 반영됩니다. 그래픽이 보이려면 게임이나 가짜 레이스(npm run mock)가 돌고 있어야 합니다.': 'Drag a box to move that group of graphics. Near the screen centre or another graphic\'s edges or centre it snaps like a magnet and a yellow guide appears (hold Alt to move freely). Scroll to resize. Saved immediately and applied to the running overlay. Graphics only show while the game or the mock race (npm run mock) is running.',
    '모두 원래대로': 'Reset all',
    '레이스는 간격·리더 차이를 자동으로 돌려 보여 주고, 세이프티카 중에는 이름 → PIT STOPS → GAINED/LOST 순으로 바뀝니다. 게임 중 Ctrl+Alt+T로 숨기거나 다시 띄울 수 있습니다. 팀 색은 "팀 로고·색"에서 바꿉니다.': 'In races the tower rotates interval and gap to leader; under the safety car it cycles names → PIT STOPS → GAINED/LOST. Press Ctrl+Alt+T in game to hide or show it. Team colours are set in "Team logos & colours".',
    '예선·연습에서 달리는 차의 랩 타임과 섹터를 아래쪽에 보여 줍니다. 예선은 항상 가운데 칸, 연습은 아래에서 고릅니다. 바꾸면 오버레이가 한 번 새로 고쳐집니다.': 'Shows lap times and sectors of running cars at the bottom in qualifying and practice. Qualifying always uses the centre columns; choose the practice layout below. The overlay reloads once when changed.',
    '연습 주행 위치': 'Practice position', '예선처럼 가운데 칸 (브라질 FP3)': 'Centre columns like qualifying (Brazil FP3)', '오른쪽에 붙임 (브라질 FP2)': 'Anchored right (Brazil FP2)',
    '차가 피트에 들어가면 오른쪽 아래에 IN PIT → 정지 시간 → 피트 레인 시간을 보여 줍니다.': 'When a car enters the pits, shows IN PIT → stop time → pit lane time at the bottom right.',
    '세이프티카 피트 손실': 'Safety car pit loss',
    '세이프티카·VSC가 나오고 10초 뒤 오른쪽 아래에 "PIT STOPS +12s TIME LOST UNDER SC / VSC" 상자를 20초 보여 줍니다 (값은 이번 레이스 피트 레인 시간으로 추정).': 'Ten seconds after a safety car or VSC, shows the "PIT STOPS +12s TIME LOST UNDER SC / VSC" box at the bottom right for 20 seconds (estimated from this race\'s pit lane times).',
    '피트 손실 상자 표시': 'Show pit loss box', '페널티 연출': 'Stewards sequence',
    '켜면 접촉이나 페널티가 났을 때 먼저 "UNDER INVESTIGATION" 배너와 순위표 노란 !를 보여 주고, 정한 시간 뒤 결과(페널티 또는 NO FURTHER INVESTIGATION)를 보여 줍니다. 끄면 게임이 준 페널티를 바로 보여 줍니다. 표시만 바뀌고 게임 판정은 바뀌지 않습니다.': 'When on, a collision or penalty first shows an "UNDER INVESTIGATION" banner and a yellow ! on the tower, then the verdict (penalty or NO FURTHER INVESTIGATION) after the set time. When off, game penalties are shown straight away. Only the display changes, not the game\'s decisions.',
    '연출 모드': 'Sequence mode', '조사 배너 → 결과까지 (초)': 'Investigation → verdict (s)', '접촉 뒤 페널티를 같은 사건으로 볼 시간 (초)': 'Window to link a penalty to a collision (s)',
    '새 리더, 페널티, 레이스 컨트롤, 패스티스트 랩, 섹터 최고 기록, LAPS TO GO가 위쪽에 자동으로 뜹니다.': 'New leader, penalties, race control, fastest lap, fastest sectors and LAPS TO GO appear at the top automatically.',
    '온보드 화면에서 속도·기어·RPM·배터리를 보여 줍니다. Ctrl+Alt+H로 켜고 끄고, Ctrl+Alt+B로 계기를 바꿉니다. 여기서는 처음 켤 때의 계기를 고릅니다.': 'Shows speed, gear, RPM and battery on onboard shots. Ctrl+Alt+H toggles it and Ctrl+Alt+B switches the gauge. Choose the gauge used when it first turns on.',
    '기본 계기': 'Default gauge', '헤일로': 'Halo', '헤일로 + 아래 호 (AERO·트랙맵·GAP)': 'Halo lower arc (AERO, track map, GAP)', '속도 상자 (T-cam)': 'Speed box (T-cam)',
    '1초 안쪽으로 붙은 배틀이 이어지면 아래쪽에 두 드라이버를 보여 줍니다. 바꾸면 오버레이가 한 번 새로 고쳐집니다.': 'When a battle within one second continues, the two drivers are shown at the bottom. The overlay reloads once when changed.',
    '모양': 'Style', 'BATTERY POWER 막대 (디자인 참고)': 'BATTERY POWER bar (design reference)', '중국 GP 카드': 'China GP card', '예전 배틀 카드 + 속도 비교': 'Classic battle cards + speed comparison',
    'Ctrl+Alt+M으로 켜고 끕니다. 트랙 모양은 차가 달리면서 배웁니다 (첫 랩 뒤부터 보입니다).': 'Toggle with Ctrl+Alt+M. The track shape is learned while cars drive (visible after the first lap).',
    '게임은 무전 내용을 보내지 않아서, 운영 화면(/debug/)에서 드라이버와 문장을 골라 띄웁니다.': 'The game does not send radio messages, so pick the driver and text on the operator page (/debug/).',
    '피트 창(Ctrl+Alt+P), 섹터 최고 기록(Ctrl+Alt+S), 스피드 트랩(Ctrl+Alt+V), 세션 정보(Ctrl+Alt+I)입니다.': 'Pit window (Ctrl+Alt+P), fastest sectors (Ctrl+Alt+S), speed trap (Ctrl+Alt+V), session info (Ctrl+Alt+I).',
    '같은 공유기(와이파이)에 있는 휴대폰·태블릿·다른 PC의 브라우저에서 아래 주소를 열면 오버레이를 볼 수 있습니다. 방송용 PC의 OBS에는 "방송용" 주소를 브라우저 소스(1920×1080)로 넣으세요. 안 열리면 Windows 방화벽에서 이 앱의 접속을 허용해 주세요. 설정은 이 PC에서만 바꿀 수 있습니다.': 'Open an address below in a browser on a phone, tablet or another PC on the same router (Wi-Fi) to see the overlay. For OBS on a streaming PC, add the "Broadcast" address as a browser source (1920×1080). If it does not open, allow this app in Windows Firewall. Settings can only be changed on this PC.',
    '방송용 (투명 배경, OBS)': 'Broadcast (transparent, OBS)', '미리보기 (배경 있음)': 'Preview (with background)', '운영 화면 (모드·팀 라디오)': 'Operator page (modes, team radio)',
    '복사': 'Copy', '복사했습니다.': 'Copied.', '공유기에 연결된 네트워크를 찾지 못했습니다.': 'No network connected to a router was found.',
    '진단 정보 (버그 리포트용)': 'Diagnostics (for bug reports)',
    '문제가 생기면 아래 내용을 복사해서 보내 주세요. 게임 데이터가 들어오고 있는지(받은 패킷 수, 마지막 패킷), 에셋이 몇 개 들어가 있는지 볼 수 있습니다.': 'If something goes wrong, copy this and send it. It shows whether game data is arriving (packets received, last packet) and how many assets are installed.',
    '불러오는 중…': 'Loading…', '새로 고침': 'Refresh', '서버에 연결하지 못했습니다.': 'Could not connect to the server.',
    '오버레이 미리보기': 'Overlay preview', '지금 서버가 그리는 화면입니다. 게임이나 가짜 레이스(npm run mock)가 돌고 있어야 그래픽이 보입니다.': 'What the server is drawing right now. Graphics only show while the game or the mock race (npm run mock) is running.',
    '오버레이 서버에 연결하지 못했습니다.': 'Could not connect to the overlay server.',
    // src/settings.ts
    '랩 결과 카드': 'Lap result card', '베스트 섹터 플래그': 'Best sector flag', '배틀 카드·배터리 막대·배틀 예고': 'Battle cards, battery bar, battle forecast', '피트박스 타이머·SC 피트 손실': 'Pit stop timer, SC pit loss',
    '드라이버 소개 자막': 'Driver lower third', '텔레메트리 HUD (헤일로·속도 상자)': 'Telemetry HUD (halo, speed box)', '상단 알림 배너': 'Top banners', '랩 타이머·결과 카드': 'Lap timer, result card',
    '알림 배너 (리더·페널티·패스티스트 랩·섹터)': 'Banners (leader, penalty, fastest lap, sector)', '헤일로 HUD': 'Halo HUD', 'LIVE SPEED 상자': 'LIVE SPEED box', '배틀 카드·배터리 막대': 'Battle cards, battery bar',
    '코너 표시기 (TURN 번호)': 'Corner indicator (TURN number)', '정보 카드 (피트 창·섹터 최고·스피드 트랩·세션 정보)': 'Info cards (pit window, fastest sectors, speed trap, session info)',
    '코너 표시기': 'Corner indicator', '정보 카드 ': 'Info cards ', '알림 배너 ': 'Banners ',
    // src/server/assetCatalog.ts
    '방송 로고 (F1 로고)': 'Broadcast logo (F1 logo)', '타워 맨 위. 흰색·투명 배경 PNG': 'Top of the tower. White on transparent PNG', 'FIA 로고': 'FIA logo',
    '타워 머리, 페널티·레이스 컨트롤 배너, SC 띠': 'Tower header, penalty / race control banners, SC band', '타이밍 스폰서 탭': 'Timing sponsor tab', '랩 타이머·결과 카드 위 탭 (예: TAG Heuer)': 'Tab above lap timer and result card (e.g. TAG Heuer)',
    '스피드 스폰서 탭': 'Speed sponsor tab', '속도 박스·속도 비교 카드 탭 (예: Aramco)': 'Speed box and speed comparison tab (e.g. Aramco)', '패스티스트 랩 아이콘': 'Fastest lap icon', '타워 보라 칸의 스톱워치': 'Stopwatch in the purple tower cell',
    '피트 창 아래 스폰서': 'Pit window sponsor', "PIT WINDOW 'powered by' 로고": "PIT WINDOW 'powered by' logo", '폴 포지션 스폰서': 'Pole position sponsor', "드라이버 소개 자막 'PIRELLI POLE POSITION' 줄 로고": "Logo on the 'PIRELLI POLE POSITION' line of the driver card",
    '헤일로 디자인 그림 1': 'Halo design image 1', 'Halo Design 1.png (1920×1080). 없으면 헤일로가 예전 CSS 모양으로 나옵니다': 'Halo Design 1.png (1920×1080). Without it the halo uses the older CSS look',
    '헤일로 디자인 그림 2': 'Halo design image 2', 'Halo Design 2.png. 있어야 지도·미니섹터 아래 호 모드(halo2)가 켜집니다': 'Halo Design 2.png. Needed for the lower arc mode with map and mini-sectors (halo2)',
    'Display Regular (본문)': 'Display Regular (body)', 'Display Bold (이름·제목)': 'Display Bold (names, titles)', 'Display Black (SC 띠 등)': 'Display Black (SC band etc.)',
    '순위 숫자 Light': 'Position digits Light', '순위 숫자 Regular': 'Position digits Regular', '순위 숫자 Bold': 'Position digits Bold',
    '차 번호 Medium': 'Car number Medium', '차 번호 SemiBold': 'Car number SemiBold', '차 번호 Bold': 'Car number Bold', '차 번호 SemiBold Italic': 'Car number SemiBold Italic', '차 번호 Bold Italic': 'Car number Bold Italic',
    '.otf 또는 .ttf': '.otf or .ttf', '브랜드 로고': 'Brand logos', 'PNG를 올리면 바로 오버레이에 반영됩니다. 되돌리면 기본 그림(또는 글자 로고)으로 돌아갑니다.': 'Upload a PNG and it is used right away. Reset returns to the default image (or text logo).',
    '팀 로고': 'Team logos', '타워, 배틀 카드, 랩 타이머 등 팀 로고가 들어가는 모든 곳에 쓰입니다. 없으면 팀 색 막대로 대신합니다.': 'Used everywhere a team logo appears (tower, battle cards, lap timer…). Without one, a team colour bar is shown.',
    '파일 이름은 성(대문자)으로 저장됩니다. 상반신이 보이는 투명 배경 PNG가 가장 잘 맞습니다. 새 드라이버는 아래 칸에 성을 적고 올리세요.': 'Files are saved under the surname (capitals). Upper-body PNGs with a transparent background fit best. For a new driver, type the surname below and upload.',
    '공식 서체 파일을 올리면 해당 굵기에 바로 쓰입니다. 없으면 무료 Titillium Web으로 대신합니다.': 'Upload official font files and they are used for that weight right away. Without them the free Titillium Web is used.',
    '언어': 'Language', '설정 앱 언어': 'Settings language',
    // 서킷 편집기·트랙맵 (2026-12-16)
    '서킷 편집기': 'Circuit editor', '서킷 편집기 열기': 'Open circuit editor', '서킷': 'Circuit',
    '지도 설정': 'Map settings', '트랙 형상': 'Track geometry', '코너': 'Corners', '섹터': 'Sectors', '피트레인': 'Pit lane', '마샬 구간·깃발': 'Marshal zones & flags', '헤일로': 'Halo', '미리보기·테스트': 'Preview & test',
    '이 서킷 내보내기': 'Export this circuit', '전체 내보내기': 'Export all', '가져오기…': 'Import…', '저장 (적용)': 'Save (apply)', '취소 (저장된 값으로)': 'Cancel (back to saved)', '↶ 되돌리기': '↶ Undo', '↷ 다시': '↷ Redo',
    '서킷 초기화…': 'Reset circuit…', '코너만 자동으로': 'Corners back to auto', '표시 설정만 전역으로': 'Display settings back to global', '마샬 구간 이름만': 'Marshal zone names only', 'DRS만': 'DRS only', '사용자 편집 전부': 'All user edits',
    '저장 안 된 변경이 있습니다 (오버레이에는 아직 예전 값)': 'Unsaved changes (the overlay still uses the old values)', '저장된 값이 오버레이에 적용돼 있습니다': 'Saved values are live on the overlay',
    '맞춤': 'Fit', '테스트 차': 'Test car', '▶ 달리기': '▶ Run', '■ 멈춤': '■ Stop', '테스트 차 빼기': 'Remove test car', '없음 (지도를 클릭해도 놓입니다)': 'None (click the map to place it)',
    '＋ 코너 추가': '＋ Add corner', '번호 다시 매기기': 'Renumber', '주행 순서로 정렬': 'Sort in driving order', '자동 후보로 되돌리기': 'Back to auto candidates',
    '진입': 'Entry', '정점': 'Apex', '탈출': 'Exit', '이름 (선택)': 'Name (optional)', '헤일로 표시': 'Show on halo', '미리 보기 거리 m': 'Preview distance m', '헤일로 글자': 'Halo text', '전역': 'global', '번호': 'number',
    '왼쪽': 'Left', '오른쪽': 'Right', '왼쪽→오른쪽': 'Left→Right', '오른쪽→왼쪽': 'Right→Left', '직선 (코너 아님)': 'Straight (not a corner)', '직접 지정': 'Custom', '모름': 'Unknown',
    '실제 값': 'Live value', '없음': 'None', '녹색': 'Green', '황색': 'Yellow', '청색': 'Blue', '트랙 전체': 'Whole track', '레드 플래그': 'Red flag', '포메이션 랩': 'Formation lap', '시뮬레이션': 'Simulation', '시뮬레이션 지우기': 'Clear simulation',
    '깃발 시뮬레이션 (편집기 미리보기에서만, 실제 방송에는 안 나감)': 'Flag simulation (editor preview only, never on the live overlay)', '지금 세션의 실제 차·깃발 함께 보기 (같은 트랙일 때)': 'Also show live cars and flags (same track only)',
    '＋ DRS 구간': '＋ DRS zone', '감지': 'Detection', '시작': 'Start', '끝': 'End', '지우기': 'Delete', '트랙 모양 다시 배우기': 'Re-learn track shape', '이 서킷만': 'This circuit only',
    '헤일로 TURN': 'Halo TURN', '코너 표시기': 'Corner indicator', '황색기 문구': 'Yellow flag text', '검증': 'Validation', '서킷 길이': 'Track length', '트랙 길이': 'Track length', '배운 중심선': 'Learned centre line', '데이터 출처': 'Data source',
    '지도 디자인 (전역 기본값)': 'Map design (global default)', '헤일로 코너 (전역 기본값)': 'Halo corners (global default)', '마샬 구간·황색기 (전역 기본값)': 'Marshal zones & yellow flags (global default)',
    '표시 모드': 'Display mode', '지도 회전 (도)': 'Map rotation (°)', '좌우 뒤집기 (표시만)': 'Mirror (display only)', '트랙 선 두께': 'Track line width', '트랙 선 색': 'Track line colour', '트랙 선 불투명도': 'Track line opacity',
    '피트레인 표시': 'Show pit lane', '피트레인 색': 'Pit lane colour', '드라이버 점 크기': 'Driver marker size', '이름표': 'Labels', '이름표 크기': 'Label size', '비추는 차 강조': 'Focused car highlight', '이름표 겹침 처리': 'Label collisions',
    '차 움직임 보간 (ms)': 'Marker interpolation (ms)', '등장 모션': 'Reveal motion', '코너 번호 표시': 'Show corner numbers', '코너 번호 크기': 'Corner number size', '섹터 경계 표시': 'Show sector boundaries', 'DRS 구간 표시': 'Show DRS zones', '주행 방향 화살표': 'Direction arrow',
    '헤일로 코너 표시': 'Show corner on halo', '다음 코너 표시 거리 (m)': 'Next corner preview distance (m)', '방향 아이콘': 'Direction icon', '코너 전환 애니메이션': 'Corner change animation', '지금 코너가 끝나면 다음 코너 미리': 'Show next corner near the exit', '다음 코너까지 남은 거리': 'Distance to next corner',
    '마샬 구간 상태 표시': 'Show marshal zone states', '구간 황색기': 'Local yellow flags', '구간 청색기': 'Local blue flags', '해제 때 잠깐 녹색 (연출)': 'Brief green on clear (visual only)', '황색기 위치 이름 (TURN 7 등)': 'Yellow flag location names (TURN 7…)',
    '확인된 사고 마커 (리타이어·충돌 이벤트)': 'Confirmed incident markers', '추정 사고 후보 (황색 구간 정차 차)': 'Estimated incident candidates (car stopped in a yellow zone)', 'SC 상태': 'SC status', 'VSC 상태': 'VSC status',
    '황색 구간 색': 'Yellow zone colour', '황색 구간 두께': 'Yellow zone width', '황색 구간 불투명도': 'Yellow zone opacity', '황색 구간 빛': 'Yellow zone glow', '발령 애니메이션 (ms)': 'Flag enter animation (ms)', '해제 애니메이션 (ms)': 'Flag exit animation (ms)', '사고 마커 유지 (ms)': 'Incident marker hold (ms)',
    '트랙 선 모양': 'Track line style', '두 줄 도로 (중계)': 'Double road line (broadcast)', '한 줄': 'Single line', '자동 후보 코너 번호도 표시': 'Also show auto-detected corner numbers', '순위표 황색기 아래 줄': 'Tower yellow flag second line', '위치 (SECTOR 2 — TURN 7)': 'Location (SECTOR 2 — TURN 7)', 'TRACK HAZARD (중계 문구)': 'TRACK HAZARD (broadcast wording)',
    '자동 (상황에 맞게)': 'Auto (by situation)', '모두 (겹치면 숨김)': 'All (hidden on collision)', '비추는 차·선두·배틀': 'Focused car, leader, battle', '비추는 차만': 'Focused car only', '끄기': 'Off', '흰 테두리 + 크게': 'White ring + larger', '빛': 'Glow', '크게만': 'Larger only',
    '자리 옮기기 (안 되면 숨김)': 'Move (hide if no room)', '겹치면 숨김': 'Hide on collision', '그대로': 'Keep', '선 그리기': 'Draw line', '페이드': 'Fade', '휘어진 화살표': 'Curved arrow', '꺾쇠': 'Chevron',
  };
  // 값이 들어간 문장 (템플릿)
  const PAT = [
    [/^새 버전 v(.+) · 소스로 실행 중이라 자동 적용이 안 됩니다 \(git pull 뒤 npm run app, 또는 릴리즈의 exe 실행\)$/, 'New version v$1 · running from source, so it cannot be applied automatically (git pull then npm run app, or run the release exe)'],
    [/^v(\S+) 받는 중… (\d+)%$/, 'Downloading v$1… $2%'],
    [/^v(\S+) 받음 \((.+)\) · "지금 업데이트"를 누르면 새 exe로 다시 엽니다$/, 'v$1 downloaded ($2) · press "Update now" to reopen with the new exe'],
    [/^v(\S+) 준비됨 · 앱을 닫으면 적용됩니다$/, 'v$1 ready · applied when you close the app'],
    [/^v(\S+) · 최신 버전입니다$/, 'v$1 · up to date'],
    [/^확인 실패: (.*)$/, 'Check failed: $1'],
    [/^형식 확인: (.*)$/, 'Check format: $1'],
    [/^(\d+)명을 추가했습니다$/, 'Added $1 drivers'],
    [/^(\d+)명을 가져왔습니다$/, 'Imported $1 drivers'],
    [/^(\d+)명을 가져왔습니다 \((\d+)건 건너뜀\)$/, 'Imported $1 drivers ($2 skipped)'],
    [/^(\d+)개를 가져왔습니다\.$/, 'Imported $1 files.'],
    [/^(\d+)개 파일을 적용했습니다 \(설정 포함\)\.$/, 'Applied $1 files (settings included).'],
    [/^(\d+)개 파일을 적용했습니다\.$/, 'Applied $1 files.'],
    [/^이 PC · (.*)$/, 'This PC · $1'],
    [/^GitHub 응답 (\d+)$/, 'GitHub response $1'], [/^시간 초과$/, 'Timed out'], [/^내려받기 응답 (\d+)$/, 'Download response $1'], [/^받은 크기가 다름 \((.*)\)$/, 'Downloaded size differs ($1)'],
  ];
  const HANGUL = /[가-힣]/;
  const tr = (s) => {
    if (!s || !HANGUL.test(s)) return s;
    const t = s.trim(); const pre = s.slice(0, s.indexOf(t)), post = s.slice(s.indexOf(t) + t.length);
    if (EN[t] !== undefined) return pre + EN[t] + post;
    for (const [re, rep] of PAT) if (re.test(t)) return pre + t.replace(re, rep) + post;
    // 'A · B'처럼 이어 붙인 글자는 조각마다
    if (t.includes(' · ')) return pre + t.split(' · ').map((x) => (x === '이 PC' ? 'This PC' : tr(x))).join(' · ') + post;
    return s;
  };
  const walk = (root) => {
    if (root.nodeType === 3) { const v = tr(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; return; }
    if (root.nodeType !== 1) return;
    for (const a of ['placeholder', 'title', 'aria-label']) { const v = root.getAttribute?.(a); if (v && HANGUL.test(v)) root.setAttribute(a, tr(v)); }
    if (root.tagName === 'OPTION' || root.tagName === 'TITLE') { const v = tr(root.textContent); if (v !== root.textContent) root.textContent = v; }
    for (const c of root.childNodes) walk(c);
  };
  window.I18N = { lang, t: (s) => (lang === 'en' ? tr(s) : s), set(l) { localStorage.setItem(KEY, l); location.reload(); } };
  if (lang !== 'en') return;
  document.documentElement.lang = 'en';
  const start = () => {
    walk(document.documentElement);
    new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'characterData') walk(m.target); else m.addedNodes.forEach(walk); if (m.type === 'attributes') walk(m.target); } })
      .observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title'] });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
