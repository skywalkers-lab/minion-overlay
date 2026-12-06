# PROGRESS

## 2026-12-05 — 1단계 구현
- 2026 라스베이거스 GP 녹화본에서 프레임 612장 추출, 방송 요소 약 40개 정리(UDP 매핑·우선순위).
- 파서: Session, LapData, Event, Participants, CarStatus, SessionHistory.
- 상태·로직·VM·디버그 렌더러, 타워 7개 모드 + auto, 상태 띠, 랩 카운터.
- Mock 시나리오(12랩, SC, 피트, 리타이어, 황색기), `.f1rec` 녹화/재생.
- 테스트 24개 통과, `tsc --noEmit` 통과. Mock을 UDP로 보내 라이브 경로 화면 캡처 확인.
- 방송용 렌더러 추가(사용자 피드백 반영). 테스트 25개.
- 다음: 사용자 리뷰 후 2단계 범위 결정. 실제 게임 UDP로 확인 필요.
