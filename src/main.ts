/**
 * 실행 진입점
 *   npm start                       게임 UDP 수신 (설정 창의 수신 포트, 기본 20777) + Debug Renderer (8080)
 *   npm start -- --record rec.f1rec 수신하면서 원본 패킷 녹화
 *   npm run mock [-- --speed 5]     Mock 레이스를 실시간(배속)으로 재생
 *   npm run mock -- --out m.f1rec   Mock 레이스를 녹화 파일로 저장만 한다
 *   npm run mock -- --udp           Mock 패킷을 UDP로 127.0.0.1:20777에 보낸다 (수신부까지 검증)
 *   npm run mock -- --quali         레이스 대신 퀄리파잉 세션 (하단 랩 타이머)
 *   npm run mock -- --practice      같은 장면을 연습 세션(FP2)으로
 *   npm run mock -- --quali --format 2025  F1 25 기본 게임 형식(22대, DRS)으로
 *   npm run mock -- --from 670      670초 지점부터 재생 (특정 장면 확인)
 *   npm run replay -- rec.f1rec [--speed 2]
 *
 * 공통 옵션: --http-port 8080, --udp-port <포트> (주면 설정 창의 수신 포트보다 우선), --assets <폴더> (기본 assets/local),
 *           --studio-dir <폴더> (챔피언십·프로젝트. 기본은 에셋 폴더 옆의 studio)
 */
import dgram from 'node:dgram';
import { OverlayEngine } from './engine.ts';
import { DEFAULT_ASSETS_DIR, startServer } from './server/server.ts';
import { DEFAULT_UDP_PORT, isUdpPort, UdpReceiver } from './udp/receiver.ts';
import { UdpForwarder } from './udp/forward.ts';
import { CURRENT_SETTINGS, OVERLAY_OPTIONS } from './settings.ts';
import { generateMockRace } from './mock/scenario.ts';
import { generateMockQualifying } from './mock/quali.ts';
import { playRecording, readRecording, Recorder } from './replay/recording.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);
const num = (name: string, def: number) => Number(arg(name) ?? def);

const command = process.argv[2] ?? 'live';
const httpPort = num('http-port', 8080);
/** --udp-port를 주면 설정 창의 수신 포트보다 우선한다 */
const cliUdpPort = arg('udp-port') === undefined ? null : num('udp-port', DEFAULT_UDP_PORT);
if (cliUdpPort !== null && !isUdpPort(cliUdpPort)) throw new Error('--udp-port는 1024~65535 사이 숫자');
const udpPort = cliUdpPort ?? DEFAULT_UDP_PORT;
const speed = num('speed', 1);

function startEngine(): OverlayEngine {
  const engine = new OverlayEngine();
  engine.on('parseError', (e) => {
    if (engine.parseErrors <= 5) console.warn('[parse]', e.message);
  });
  engine.start();
  // 마지막으로 쓴 운영 모드는 게임을 받는 실행에서만 이어 간다 (mock·replay는 늘 실시간 화면을 보려는 것)
  startServer(engine, httpPort, arg('assets') ?? DEFAULT_ASSETS_DIR, { studioDir: arg('studio-dir'), remember: command === 'live' });
  return engine;
}

async function main(): Promise<void> {
  switch (command) {
    case 'live':
    case 'record': {
      const engine = startEngine();
      const recPath = arg('record') ?? (command === 'record' ? process.argv[3] : undefined);
      const rec = recPath ? new Recorder(recPath) : null;
      if (rec) console.log(`[record] ${recPath}`);
      // 다른 프로그램으로 전달 (설정 > 일반 > UDP 전달). 설정은 서버가 읽어 OVERLAY_OPTIONS에 넣는다
      const fwd = new UdpForwarder();
      engine.forwarder = fwd;
      // 수신 포트 (설정 > 일반 > 데이터 수신 포트). 실행 중에 바꾸면 서버가 receiver.setPort를 부른다
      const receiver = new UdpReceiver((buf) => {
        rec?.write(buf);
        fwd.configure(OVERLAY_OPTIONS.udpForward, receiver.status().port);
        fwd.forward(buf);
        engine.ingest(buf);
      }, cliUdpPort);
      engine.receiver = receiver;
      await receiver.setPort(CURRENT_SETTINGS.network.udpPort);
      process.on('SIGINT', () => {
        rec?.close();
        if (rec) console.log(`[record] ${rec.count} packets saved`);
        process.exit(0);
      });
      break;
    }
    case 'mock': {
      const gen = () => (flag('practice') ? generateMockQualifying({ sessionType: 2, format: num('format', 2026) }) : flag('quali') ? generateMockQualifying({ format: num('format', 2026) }) : generateMockRace());
      const out = arg('out');
      if (out) {
        const rec = new Recorder(out);
        for (const p of gen()) rec.write(p.data, p.t);
        rec.close();
        console.log(`[mock] ${rec.count} packets → ${out}`);
        return;
      }
      const packets = [...gen()].map((p) => ({ elapsedMs: p.t, data: p.data }));
      if (flag('udp')) {
        const sock = dgram.createSocket('udp4');
        console.log(`[mock] sending ${packets.length} packets to 127.0.0.1:${udpPort} at x${speed}`);
        await playRecording(packets, (b) => sock.send(b, udpPort, '127.0.0.1'), speed);
        sock.close();
        return;
      }
      const engine = startEngine();
      // --from 초: 그 시점까지는 바로 넣고 거기서부터 재생 (특정 장면 확인용)
      const fromMs = num('from', 0) * 1000;
      const head = packets.filter((p) => p.elapsedMs < fromMs);
      for (const p of head) engine.ingest(p.data);
      const rest = packets.filter((p) => p.elapsedMs >= fromMs).map((p) => ({ ...p, elapsedMs: p.elapsedMs - fromMs }));
      console.log(`[mock] playing ${rest.length} packets at x${speed}${fromMs ? ` from ${fromMs / 1000}s` : ''}`);
      await playRecording(rest, (b) => engine.ingest(b), speed);
      console.log('[mock] finished (서버는 계속 떠 있음, Ctrl+C로 종료)');
      break;
    }
    case 'replay': {
      const file = process.argv[3];
      if (!file || file.startsWith('--')) throw new Error('usage: npm run replay -- <file.f1rec> [--speed n]');
      const packets = readRecording(file);
      const engine = startEngine();
      console.log(`[replay] ${file}: ${packets.length} packets at x${speed}`);
      await playRecording(packets, (b) => engine.ingest(b), speed);
      console.log('[replay] finished');
      break;
    }
    default:
      throw new Error(`unknown command: ${command}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
