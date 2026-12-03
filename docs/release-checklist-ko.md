# MutantGate 릴리스 체크리스트 (판매 직전)

최종 갱신: 2026-12-04 (KST) · 기준 패키지: `mvp/mutantgate` v1.0.0
이 문서는 "지금 상태에서 실제로 팔기까지 남은 일"만 담습니다. 각 항목은 실행 명령과
확인 방법을 함께 적었고, 이미 실측으로 끝난 항목은 **[완료]** 로 표시했습니다.

---

## 0. 현재 상태 요약

| 영역 | 상태 | 근거 |
| --- | --- | --- |
| TypeScript 빌드·타입 검사 | 완료 | `npm run typecheck`, `npm run build` 통과 |
| 단위·통합·MCP 테스트 | 완료 | **143개 통과 / 0 실패** (Node 22.20.0, 2.9초) |
| 실제 오픈소스 저장소 벤치마크 | 완료 | `unjs/defu` PR #111, Stryker 10.1.1 실측 → `docs/benchmark-real.md` |
| Before/After 루프 | 완료 | 52.9%(exit 1) → 91.2%(exit 0), 같은 34개 변이·같은 19초 |
| GitHub Action 진입점 | 완료 | 실제 Stryker로 `score=91.2, plan=solo, exit 0` |
| MCP 서버 (stdio) | 완료 | 실제 저장소에서 `initialize → tools/list → scan → fix_prompt` 실측 |
| Stryker 10 호환 | 완료 | `--configFile`/`--jsonReporterFile` 제거 대응 + 테스트 |
| 판매용 Ed25519 키 | **생성 완료, 보관 이동 필요** | 지문 `nAwvdnDh9cct1dzL`, §1 참고 |
| npm·Marketplace·Polar·MCP 레지스트리 등록 | **미완 (외부 계정 작업)** | §3 |

---

## 1. 서명 키 (Ed25519, 오프라인 라이선스 `mg1.`)

### 1.1 이번에 생성한 키

| 항목 | 값 |
| --- | --- |
| 지문 (SHA-256/SPKI 앞 16자, base64url) | `nAwvdnDh9cct1dzL` |
| 공개키 내장 위치 | `src/license-key.ts` → `EMBEDDED_PUBLIC_KEY_PEM` |
| 개인키 파일 | `mvp/mutantgate/.keys/mutantgate-signing-key.pem` (권한 600, `.gitignore`에 등록) |
| 공개키 파일 | `mvp/mutantgate/.keys/mutantgate-signing-key.pub.pem` |

> **지금 해야 할 일:** 개인키 파일을 1Password/Bitwarden 같은 비밀번호 관리자(또는
> 회사 볼트)로 옮기고, 작업 공간의 `.keys/` 폴더는 삭제하세요. 개인키가 이 작업
> 공간에 남아 있는 동안은 노트북 백업·동기화·스크린 기록 어디로든 새어 나갈 수 있습니다.
> 절대 git에 커밋하거나, 채팅·이슈·PR·CI 로그에 붙이지 마세요. 이 문서에도 값은
> 쓰지 않습니다(지문만 기록).

### 1.2 다시 생성해야 할 때 (로테이션)

```bash
node scripts/generate-signing-keys.mjs --out ~/keys/mutantgate --force
```

스크립트가 출력하는 TypeScript 상수를 `src/license-key.ts`의
`EMBEDDED_PUBLIC_KEY_PEM`에 붙이고 빌드·테스트합니다.

```bash
npm run build && npm test
```

로테이션 순서(중요):

1. 새 키 쌍 생성 → 지문 기록.
2. 공개키 교체 → 빌드 → 테스트 143개 통과 확인.
3. 새 버전을 npm/Action에 배포.
4. **기존 고객 라이선스는 새 공개키로 검증되지 않습니다.** 고객별로
   `tools/mint-license.mjs`로 재발급하고, 최소 30일 전에 공지하세요.
5. 구 공개키를 계속 받아야 하는 과도기에는 고객이
   `MUTANTGATE_LICENSE_PUBLIC_KEY` 환경변수로 구 공개키를 지정할 수 있습니다(문서화됨).
6. 지문을 이 문서 표에 추가하고, 이전 지문은 "폐기"로 표시.
7. 개인키는 새 것으로만 보관하고 구 개인키는 파기.

### 1.3 라이선스 발급 (고객 1명당 1회)

```bash
node tools/mint-license.mjs \
  --plan solo \                     # solo | team | self-hosted
  --org org_xxxxxxxx \              # Polar organization id
  --days 365 \
  --sub customer@example.com \
  --key ~/keys/mutantgate/signing-key.pem
# → mg1.eyJ2IjoxLCJwbGFuIjoic29sbyIs...  (고객에게 이메일로 전달)
```

- 발급 결과는 `mg1.` 토큰 한 줄입니다. 고객은 이를 CI 시크릿
  `MUTANTGATE_LICENSE_KEY`에 넣습니다.
- 발급 기록(고객·플랜·org·만료일·지문)은 별도 스프레드시트에 남기세요. 토큰 자체를
  일반 채팅에 다시 붙이지 않는 편이 안전합니다.
- 테스트 픽스처 키(`tests/fixtures/license/`)는 **판매용이 아닙니다**. 이번 업그레이드
  전에는 내장 공개키가 테스트 픽스처와 같아서, 저장소를 가진 사람이면 누구나 라이선스를
  위조할 수 있었습니다. 지금은 분리되어 있습니다(테스트 143개가 이 분리를 전제로 통과).

### 1.4 키 관련 확인 명령

```bash
# 내장 공개키 지문 확인 (nAwvdnDh9cct1dzL 가 나와야 함)
node -e "
const {createPublicKey,createHash}=require('node:crypto');
const pem=require('./dist/src/license-key.js').EMBEDDED_PUBLIC_KEY_PEM;
console.log(createHash('sha256').update(createPublicKey(pem).export({type:'spki',format:'der'})).digest('base64url').slice(0,16));
"
```

---

## 2. Stryker 호환성

- 실측 버전: `@stryker-mutator/core` **10.1.1** + `@stryker-mutator/vitest-runner` 10.1.1,
  vitest 4.1.12, Node 22.20.0.
- Stryker 10에서 바뀐 두 가지를 MutantGate가 자동 처리합니다.
  - `--configFile` 제거 → `stryker run [configFile]` 위치 인자.
  - `--jsonReporterFile` 제거 → 설정 파일의 `jsonReporter.fileName`. MutantGate는
    프로젝트 설정을 상속하는 임시 오버레이 설정을 만들어 리포트 경로만 고정합니다.
- Stryker 8~9는 기존 플래그를 그대로 사용합니다. 버전을 감지할 수 없는 전역 바이너리는
  레거시 플래그 거부 시 자동으로 한 번 재시도합니다.
- 새 Stryker 메이저(11+)가 나오면 `docs/benchmark-real.md` §7 절차로 재확인:
  `node dist/src/cli.js --base <base> --head HEAD --verbose` 로 실제 실행 →
  `npm test` 143개 → README의 "Stryker versions" 절 갱신.

---

## 3. 배포 체크리스트 (외부 계정 작업)

### 3.1 npm

```bash
cd mvp/mutantgate
npm run build && npm test          # 143개 통과
npm pack --dry-run                 # 포함 파일 확인 (dist/src, action.yml, README, LICENSE)
npm publish --access public        # name: mutantgate, bins: mutantgate / mutantgate-mcp
```

- `files`에 `llms.txt`, `server.json`, `smithery.yaml`도 넣을지 결정하세요. 현재는
  저장소 루트 문서로 두었고 패키지에는 포함되지 않습니다(MCP 레지스트리는 npm 패키지의
  `mcpName`만 확인).
- 발행 후: `npx -y mutantgate --version`, `npx -y mutantgate mcp` 핸드셰이크 확인.

### 3.2 GitHub 저장소·Action

- 저장소 이름은 `luckystore1/mutantgate`로 확정됐다(코드·문서 전부 반영). 남은 placeholder는
  지원 이메일 `security@mutantgate.dev`와 `https://polar.sh/mutantgate` 두 개다
  (README, action.yml, package.json, llms.txt, docs 전부).
- `dist/`가 커밋되어 있어야 Action이 바로 동작합니다(dist-in-sync CI 잡이 검사).
- 태그: `v1.0.0` + 이동 태그 `v1` (`git tag -f v1`), Marketplace 등록은 태그 후.
- `action.yml`의 `runs.using: node24` — GitHub 호스팅 러너는 지원. 오래된 self-hosted
  러너는 Node 24가 없을 수 있으니 README 트러블슈팅에 한 줄 추가 권장.

### 3.3 Polar (결제·라이선스)

- 상품 3종: Solo Pro($12/월 또는 $99/년, repo당), Team($49/월, 5 repo),
  Self-hosted($299/월).
- license-key benefit 생성 후 benefit id를 `MUTANTGATE_BENEFIT_SOLO/TEAM/SELF_HOSTED`에 매핑.
- `MUTANTGATE_POLAR_ORGANIZATION_ID` 설정.
- 실제 키 1개로 `validate → plan 매핑 → PR 코멘트` 1회 E2E 확인(모의 서버가 아닌 실 API).

### 3.4 MCP 레지스트리·Smithery

```bash
# 공식 레지스트리 (server.json, name=io.github.luckystore1/mutantgate)
mcp-publisher login github
mcp-publisher publish          # package.json의 mcpName과 server.json의 name이 일치해야 함
```

- `server.json` 스키마: `2025-12-11`, 패키지 식별자 `mutantgate`,
  `packageArguments: [{type: "positional", value: "mcp"}]` — 즉 `npx -y mutantgate mcp`.
- Smithery: 저장소에 `smithery.yaml`이 있으므로 Smithery 대시보드에서 GitHub 연동 후
  배포. `commandFunction`이 `npx -y mutantgate mcp`를 실행합니다.
- 등록 후 확인: 레지스트리에서 검색 → 클라이언트에서 설치 → `tools/list` 3개 노출.

### 3.5 AI 노출 문서

- `llms.txt`를 (a) 저장소 루트, (b) `https://mutantgate.dev/llms.txt` 둘 다 제공.
  웹 서버는 `text/plain; charset=utf-8`로 응답해야 하며, 인증·쿠키 없이 접근 가능해야 합니다.
- `docs/agent-snippets.md`는 저장소 링크로 충분하지만, 사이트에도 같은 내용을 올리면
  에이전트가 바로 복사합니다.
- README·llms.txt의 수치(52.9% → 91.2%, 19초/10초, 143개 테스트)는 새 벤치마크를 돌리면
  반드시 같이 갱신하세요. 검증하지 않은 수치를 추가하지 않는 것이 이 제품의 신뢰도입니다.

---

## 4. 발행 전 최종 검증 (복붙)

```bash
cd mvp/mutantgate                 # Node 20.11 이상 (CI는 20/22/24)

npm ci
npm run typecheck
npm test                                   # 143 pass
bash scripts/demo-selfcheck.sh             # Free/Pro CLI 실측
bash scripts/action-smoke.sh               # Action 진입점 실측

# 실제 오픈소스 저장소 재현(네트워크 필요)
#   docs/benchmark-real.md §Setup 그대로: defu #111 base/head tarball → git commit 2개
#   → Stryker 10.1.1 설치 → node dist/src/cli.js --base <base> --head HEAD --threshold 70

# MCP 스모크
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node dist/src/cli.js mcp

# 레지스트리 메타데이터
node -e "JSON.parse(require('fs').readFileSync('server.json','utf8'));console.log('server.json ok')"
```

---

## 5. 발행 후 스모크 (실사용자 경로)

```bash
npx -y mutantgate --version
npx -y mutantgate mcp --help
# 아무 TypeScript 저장소에서:
npx -y mutantgate --base origin/main --threshold 70 --mutate-args   # 즉시, 무료
npx -y mutantgate --base origin/main --threshold 70                 # 실제 실행
```

- Pro: 발급한 `mg1.` 토큰으로 `--license-key ... --offline-license --print-fix-prompt`
  → 프롬프트 파일 생성 확인.
- Action: 테스트 PR 1개에서 `score`, `verdict`, `plan` 출력과 (Pro) 코멘트 1개만
  생성·갱신되는지 확인.

---

## 6. 롤백·장애 대응

- 배포 후 치명 버그: `npm dist-tag add mutantgate@<이전버전> latest`, Action 태그 `v1`을
  이전 커밋으로 이동.
- 라이선스 서버(Polar) 장애: MutantGate는 캐시 7일 유예 후 Free로 강등되며 **머지를
  막지 않습니다.** 고객 문의 시 이 동작을 설명하세요.
- 키 유출 의심: 즉시 §1.2 로테이션. 유출된 개인키로 발급된 토큰은 `jti`/`sub`로 추적해
  전부 재발급.
- 리포트 경로 문제(Stryker 10): `--verbose`로 감지된 메이저 버전과 사용된 설정 파일을
  확인. TypeScript 설정(`stryker.conf.ts`)을 쓰는 프로젝트는 경고가 뜨며, 설정에
  `jsonReporter.fileName`을 직접 넣어야 합니다.

---

## 7. 아직 정해야 할 것

1. 지원 이메일과 Polar 체크아웃 URL (저장소는 `luckystore1/mutantgate`로 확정,
   `security@mutantgate.dev`·`polar.sh/mutantgate`는 아직 placeholder).
2. 가격 최종 확인: Solo $12/월·$99/년, Team $49/월, Self-hosted $299/월.
3. `mutantgate.dev` 도메인 보유 여부와 llms.txt 호스팅 방식.
4. npm 배포 계정(2FA)과 Polar 조직 소유자.
