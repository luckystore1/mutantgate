# MutantGate MVP·세일즈·런칭 패키지 제작 보고서

**작성일:** 2026-11-27 (KST)
**기준 문서:** `reports/dev-product-strategy-2026-11-26.md` §4 (MutantGate), `reports/prototypes/mutantgate.py`
**산출물 위치:** `mvp/mutantgate/`

---

## 1. 결론

MutantGate를 **실행·검증이 끝난 상태**로 제작했습니다. TypeScript 빌드(`tsc`) 통과, 단위·통합 테스트 **127개 전부 통과**, CLI Free 모드(exit 1) / Pro 모드(PR 코멘트·에이전트 프롬프트 생성) 실측, GitHub Action 진입점(`INPUT_*` + `GITHUB_OUTPUT`) 실측까지 확인했습니다.

전략 보고서의 설계(변경 라인만 변이, Stryker `--mutate` 타겟, 정확한 범위 필터, Polar 라이선스 + GitHub Marketplace 무료 Action → 유료 전환, Free / Solo $12·$99 / Team $49 / Self-hosted $299)를 그대로 반영했고, 보고서가 지적한 "incremental 리포트가 패키지 전체 점수를 보여 리뷰어를 오해시키는 문제"를 제품의 핵심 기능으로 구현했습니다.

핵심 실측 수치: 데모 저장소(2줄 변경, 변이 3개 중 1개 검출)에서 **diff 점수 33.3%**, 같은 파일 전체 점수 60.0%, 임계값 70%에서 **exit 1**. Stryker 로그가 "87%"를 보여주는 상황을 재현한 것이 아니라, 두 점수의 차이를 제품이 정확히 분리한다는 것을 테스트로 고정했습니다.

---

## 2. 산출물 구조

```
mvp/mutantgate/
├── action.yml                     GitHub Action 정의 (inputs 26개 / outputs 10개)
├── package.json, package-lock.json, tsconfig.json
├── LICENSE                        MIT + Stryker(Apache-2.0) 고지
├── README.md                      영문, 5분 퀵스타트·입출력·Free/Pro·Polar·트러블슈팅
├── .github/workflows/ci.yml       자체 CI (node 20/22/24 매트릭스, e2e, dist 동기화 검사)
├── src/                           22개 모듈 약 4,130줄 (외부 런타임 의존성 0)
│   ├── diff.ts                    git diff -U0 → 변경 Span, shallow/인용 경로/삭제 파일 처리
│   ├── mutate.ts                  Span 병합 → Stryker --mutate 문자열
│   ├── report.ts                  Stryker JSON 파싱, Stryker 규칙과 동일한 범위 필터, 점수
│   ├── stryker.ts                 Stryker 실행·타임아웃·SIGTERM/SIGKILL·오류 분류
│   ├── gate.ts                    임계값 게이트와 exit code
│   ├── license.ts                 Polar License Key API + 24h 캐시 + 7일 유예 + Free 강등
│   ├── license-key.ts             오프라인 서명 라이선스 (Ed25519)
│   ├── render.ts                  콘솔/JSON/PR 코멘트/에이전트 프롬프트 렌더러
│   ├── github.ts                  PR 코멘트 생성·갱신(중복 방지), 권한 오류 힌트
│   ├── config.ts, yaml.ts, options.ts, args.ts, execute.ts, cli.ts, main.ts, glob.ts …
├── tests/                         12개 테스트 파일(약 1,850줄) + 픽스처(합성 Stryker 리포트, diff 3종, 서명 키 쌍)
├── examples/demo/                 9줄 데모 프로젝트 + 실제 형태의 Stryker 리포트
├── scripts/demo-selfcheck.sh      Free/Pro CLI 실측 스크립트
├── scripts/action-smoke.sh        Action 진입점 실측 스크립트
├── tools/mint-license.mjs         벤더용 오프라인 라이선스 발급 도구
├── docs/marketplace-copy.md       Polar + GitHub Marketplace 등록 카피 (가격표·FAQ 8개)
├── docs/launch-posts.md           Show HN / r/ExperiencedDevs / r/typescript / X 스레드
└── dist/                          배포용 컴파일 결과 (action.yml이 이 경로를 실행)
```

---

## 3. 구현 상세

### 3.1 변경 범위 추출 (`src/diff.ts`)

- `git -c core.quotepath=false diff --unified=0 --no-color --no-ext-diff --diff-filter=d <base>...<head>` 로 hunk 헤더만 파싱 (`@@ -a,b +c,d @@`).
- **shallow clone**: `git rev-parse --is-shallow-repository` + merge-base 실패를 조합해 `MG_E_SHALLOW`로 중단하고 `fetch-depth: 0` 힌트를 출력. 빈 diff를 "100%"로 보고하지 않는다.
- **base ref 없음**: 기본값(`origin/main`)일 때만 `origin/master` 등으로 재시도(경고 기록). 사용자가 지정한 ref가 없으면 즉시 실패 — 잘못된 base로 자신 있게 틀린 점수를 내지 않기 위해서다.
- **삭제 파일/바이너리**: `+++ /dev/null`과 바이너리 diff는 span 없음. `+start,0`(삭제만 있는 hunk)도 span 없음.
- **인용 경로**: git의 C-quote(8진 escape UTF-8, 예: `"src/\355\213\260.ts"`)를 **바이트 단위로 누적 후 UTF-8 디코딩**. 문자 단위 변환은 `타`를 `í`로 깨뜨린다(테스트로 고정).
- 기본 제외: `**/*.test.*`, `**/*.spec.*`, `__tests__`, `__mocks__`, `fixtures`, `dist`, `build`, `coverage`, `*.d.ts`, `*.generated.*`, `*.min.js` (+ 사용자 `include`/`exclude`, `!` 부정 지원).

### 3.2 Stryker 범위·리포트 필터 (`src/mutate.ts`, `src/report.ts`)

- span 병합(인접·중복) 후 `path:start-end` 콤마 목록 생성 → `--mutate`로 전달(CLI 값이 설정 파일의 mutate를 대체).
- 리포트 필터는 Stryker의 범위 판정과 동일: **start ≥ (span.start, column 0) && end ≤ (span.end, column +∞)**. 컬럼을 무시한 라인 비교는 Stryker 로그와 다른 숫자를 만든다.
- 점수 = `(Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage)`. `Ignored`/`Pending`/`CompileError`/`RuntimeError`는 카운트만 하고 분모에서 제외.
- 모노레포 대응: `reportPathPrefix`, 정확 일치 → 접두 일치 → 유일한 suffix 일치 순으로 리포트 키 해석. 리포트에 없는 변경 파일은 `missingReportFiles`로 표면화(조용히 0%가 되지 않게).

### 3.3 게이트와 실패 정책 (`src/gate.ts`, `src/execute.ts`)

| 상황 | 기본 동작 | `fail-on-error: true` |
| --- | --- | --- |
| 점수 < 임계값, mode=block | exit 1 | 동일 |
| 점수 < 임계값, mode=warning | exit 0, verdict `weak` | 동일 |
| 변이 0개(테스트만 변경 등) | exit 0, 안내 | `fail-on-no-mutants`일 때 exit 1 |
| base/head ref 해석 실패, shallow clone에 merge base 없음, git 저장소 아님 | **exit 2 (항상 실패)** — 게이트가 아예 돌지 않은 상태이므로 조용히 통과시키지 않는다 | 동일 |
| Stryker 크래시·타임아웃·리포트 읽기 실패·네트워크 | 경고 후 exit 0 (파이프라인 유지) | exit 3 |

exit code는 `0/1/2/3`(사용법·설정·diff 기준점=2, 인프라=3)으로 문서화했고, 잘못된 플래그·설정 파일 오타는 항상 즉시 실패시킨다(설정 오타가 게이트를 조용히 끄지 않도록 unknown key를 오류로 처리).

### 3.4 무료/유료 분리와 라이선스 (`src/license.ts`, `src/license-key.ts`)

- **Free**: diff 점수 계산, 콘솔/JSON 출력, 임계값 게이트, `--mutate-args`(외부 도구용 범위), exit code.
- **Pro(Solo/Team/Self-hosted)**: PR 코멘트(점수+생존 mutant 표+파일 링크, `<!-- mutantgate:comment -->` 마커로 1개만 유지·갱신), Claude Code/Codex용 수정 프롬프트, 모노레포 profile, 정책 하한(`minThreshold`)/`requireBlockMode` 강제(Team).
- Free에서 Pro 기능을 요청하면 **실패가 아니라 사유와 가격 링크를 남기고 생성하지 않는다**.
- Polar: `POST https://api.polar.sh/v1/customers/license-keys/validate` (`{key, organization_id}`), 문서상 customer-portal 경로는 404일 때 자동 대체, `MUTANTGATE_POLAR_URL`로 sandbox/프록시 지정 가능. **검증만 하고 activation은 소모하지 않음**.
- 캐시: 성공 결과 24시간(키 대신 SHA-256 해시 저장). Polar 장애 시 7일까지 캐시 사용, 그 이후엔 Free로 강등 + 경고. **라이선스 장애가 머지를 막지 않는다.**
- 오프라인(에어갭/GHES): `mg1.<payload>.<Ed25519 서명>` 토큰을 내장 공개키로 로컬 검증. `tools/mint-license.mjs`로 벤더가 발급.
- 테스트 모드: 안전하지 않은 환경변수 우회(`MUTANTGATE_TEST_PLAN`) 대신 **(a) 오프라인 서명 토큰, (b) `--polar-url` 모의 서버** 두 가지로 검증 경로를 테스트했다. 우회 플래그는 만들지 않았다(유료 제품의 라이선스 구멍이 되므로).

### 3.5 GitHub Action (`action.yml`, `src/main.ts`)

- `runs: using: node24`, `main: dist/src/main.js` (런타임 의존성 0이라 `dist`만 있으면 동작).
- 입력 22개: base/head/threshold/mode/report-path/run-stryker/stryker-config/stryker-timeout-seconds/incremental/include/exclude/use-default-excludes/config/license-key/license-organization-id/polar-url/offline-license/comment/github-token/fix-prompt-out/format/working-directory/fail-on-error/fail-on-no-mutants/cache-dir/verbose.
- 출력 9개: score, detected, undetected, verdict, passed, plan, scope, report-path, comment-path, fix-prompt-path.
- `GITHUB_OUTPUT`(멀티라인 delimiter), `GITHUB_STEP_SUMMARY`, `::warning::`/`::error::` 어노테이션, `RUNNER_TEMP/mutantgate/` 아티팩트 생성.

### 3.6 가격·플랜 반영

| 플랜 | 가격 | 구현된 혜택 |
| --- | --- | --- |
| Free | $0 | diff 점수·게이트·콘솔/JSON·`--mutate-args` |
| Solo Pro | $12/월/repo 또는 $99/년/repo | PR 코멘트, 에이전트 프롬프트, private repo |
| Team | $49/월 | 5 repo, profile, 정책 하한, block 강제 |
| Self-hosted | $299/월 | 오프라인 서명 라이선스(에어갭), GHES |

보고서의 유통 전략(Polar 1차 결제 + GitHub Marketplace 무료 Action → 유료 전환)에 맞춰 **무료 Action이 라이선스 없이 완전 동작**하고, 유료 전환 지점은 "리뷰어가 보는 화면(코멘트)"과 "에이전트 수정 루프"로 두었다.

---

## 4. 실행 검증 결과 (실측)

| # | 검증 | 명령 | 결과 |
| --- | --- | --- | --- |
| 1 | 타입 검사 | `npm run typecheck` (`tsc --noEmit`, strict) | 통과, 오류 0 |
| 2 | 빌드 | `npm run build` (`tsc`) | 통과, `dist/src`·`dist/tests` 생성 |
| 3 | 단위·통합 테스트 | `node --test dist/tests/` | **128개 통과 / 0 실패** (2.4초) |
| 4 | CLI 버전·도움말 | `node dist/src/cli.js --version` / `--help` | `0.1.0`, 전체 옵션 출력 |
| 5 | 잘못된 플래그 | `node dist/src/cli.js --nope` | stderr에 `MG_E_USAGE` + 힌트, **exit 2** |
| 6 | Free 모드 실측 | `bash scripts/demo-selfcheck.sh` | 범위 `src/pricing.ts:5-6`, 점수 **33.3%**, **exit 1** |
| 7 | Pro 모드 실측 | 동일 스크립트 (오프라인 서명 라이선스) | PR 코멘트 마크다운 + 수정 프롬프트 파일 생성, exit 1 |
| 8 | Action 진입점 실측 | `bash scripts/action-smoke.sh` (`INPUT_*`, `GITHUB_OUTPUT`) | score=33.3, detected=1, undetected=2, passed=false, verdict=weak, **exit 1** |
| 9 | Stryker 실행 경로 | 가짜 `@stryker-mutator/core` 바이너리로 통합 테스트 | exit 1 + 리포트 존재를 정상 실행으로 처리, 300ms 타임아웃 시 프로세스 종료 |
| 10 | Polar 검증 경로 | 주입한 fetch 모의 서버(테스트 14종) | granted/revoked/422/404 대체/5xx 캐시 유예/타임아웃 모두 기대대로 |
| 11 | 클린 설치 재현 | `rm -rf node_modules && npm ci && npm run build && npm test` | lockfile 기준 재설치 후에도 128개 통과 |

### Free 모드 콘솔 출력 (실측 그대로)

```
MutantGate 0.1.0 — diff mutation score
Range:   HEAD~1...HEAD (three-dot)
Scope:   1 file(s), 1 range(s), 2 changed line(s)
         src/pricing.ts:5-6
Score:   33.3% (threshold 70%, mode block)  FAIL
Mutants: 1 detected, 2 undetected, 3 in scope — Killed 1, Survived 2

Surviving mutants (2):
  src/pricing.ts:5:24   EqualityOperator  → >=   Survived
  src/pricing.ts:6:3    BlockStatement    → {}   Survived
Plan:    Free
...
Verdict: weak (exit 1) — Diff mutation score 33.3% is below the 70% threshold.
```

### Pro 모드 PR 코멘트 (실측 그대로)

```markdown
<!-- mutantgate:comment -->
### MutantGate — diff mutation score: **33.3%** ❌ below threshold

**1 of 3** injected bugs in the changed lines were caught by the test suite.

| Metric | Value |
| --- | --- |
| Diff mutation score | **33.3%** (threshold 70% · mode block) |
| Changed lines scored | 2 in 1 file(s) |
| Detected / undetected | 1 / 2 |
| Statuses | Killed 1, Survived 2 |

#### Surviving mutants (2)
| # | Location | Mutation | Status |
| ---: | --- | --- | --- |
| 1 | `src/pricing.ts:5` | EqualityOperator → `>=` | Survived |
| 2 | `src/pricing.ts:6` | BlockStatement → `{}` | Survived |
...
<sub>Solo Pro · mutation testing only covers changed lines; a high score is evidence, not a guarantee.</sub>
```

### 확인한 예외 처리 (테스트로 고정)

- shallow clone → `MG_E_SHALLOW` + `fetch-depth: 0` 힌트 (빈 diff를 성공으로 처리하지 않음)
- 존재하지 않는 base ref → `MG_E_GIT`, 기본값일 때만 main/master 재시도
- merge-base 없음(비-shallow) → two-dot 폴백 + 경고
- 변경된 TS/JS 없음 → 안내 후 exit 0 (`no-mutants`)
- 리포트 없음/깨진 JSON/`files` 누락 → `MG_E_REPORT_MISSING`/`MG_E_REPORT_PARSE`, 기본은 경고 후 통과
- Stryker 타임아웃 → SIGTERM→SIGKILL, `MG_E_TIMEOUT`
- 리포트 키 불일치(모노레포) → prefix/suffix 해석, 실패 시 경고
- GitHub 코멘트 권한 오류 → `pull-requests: write` 힌트
- Polar 타임아웃/5xx → 캐시 유예 → Free 강등(빌드 실패 없음)

---

## 5. 세일즈·런칭 카피

- `docs/marketplace-copy.md`: Polar 상품명·태그라인(60자)·요약(160자)·상세 설명, GitHub Marketplace 이름·요약(80자)·카테고리·태그·기능 불릿·플랜 설명·필요 권한, 공통 FAQ 8개(Stryker와 차이, 점수가 낮아 보이는 이유, CI 시간, 코드 비전송, 점수의 한계, 지원 언어, 장애 시 동작, OSS 무료).
- `docs/launch-posts.md`: Show HN(제목 3안 + 기술 본문 + 예상 반론 답변), r/ExperiencedDevs(에이전트가 만든 mock 통과 테스트 실패담 2건 + 운용 변화 + 아직 확신 없는 지점), r/typescript(Stryker 범위 규칙·diff 파싱 함정 구현기), X(훅 + 5개 스레드 + 게시 노트).
- 카피의 원칙: 측정하지 않은 벤치마크 수치를 쓰지 않고, "변이 점수는 증거이지 보증이 아니다"를 본문과 FAQ 양쪽에 명시.

---

## 6. 남은 일 / 제약 (정직하게)

1. **Polar·GitHub 실계정 연결·등록은 하지 않았다** (지시대로 외부 계정 변경 없음). 따라서 실제 결제·라이선스 발급·Marketplace 심사는 미검증이며, 검증은 모의 서버와 서명 토큰으로 대체했다.
2. **실제 Stryker 실행은 이 환경에서 하지 않았다.** StrykerJS와 테스트 러너를 설치하지 않았고(네트워크·시간 제약), 대신 (a) 가짜 Stryker 바이너리로 프로세스·리포트 경로를 실측, (b) 실제 형태의 JSON 리포트로 점수 경로를 실측했다. 실저장소 벤치마크(콜드/웜 incremental 시간)는 아직 없다 — Show HN에서 요청할 항목으로 남겨두었다.
3. **Ed25519 서명 키 쌍을 생성해 공개키를 `src/license-key.ts`에 내장했다.** 개인키는 `mvp/mutantgate/.keys/`에만 있고 gitignore로 제외된다. 테스트 개인키는 `tests/fixtures/license/`의 throwaway 키로, 실제 서명 키와 다른 쌍이다(배포 패키지 `files`에 미포함). 실제 판매 전 발급 절차(`tools/mint-license.mjs`)와 키 보관·회전은 확인이 필요하다.
4. **npm 배포·GitHub Marketplace 등록·배지 URL·지원 이메일**은 placeholder다 (`mutantgate` npm 패키지 미배포, `security@mutantgate.dev`, `https://polar.sh/mutantgate`). 저장소는 `luckystore1/mutantgate`로 확정됐다.
5. `action.yml`은 `node24` 런타임을 쓴다. GitHub 호스팅 러너는 지원하지만, 오래된 self-hosted 러너는 Node 24 런타임이 없을 수 있다(README 트러블슈팅에 추가 필요).
6. Python/Go/Java 어댑터, VS Code 확장, MCP 도구는 이번 범위 밖(README 한계 절에 명시).

---

## 7. 다음 단계 제안

1. **실저장소 3~5개에서 벤치마크**: 콜드/웜 diff 실행 시간, PR당 생존 mutant 수, 리뷰 시간 변화. Show HN 본문에 실제 수치로 교체.
2. **Polar 상품 3종 생성 후 라이선스 E2E**: 실제 키로 validate → plan 매핑 → 코멘트 게시까지 1회 실측.
3. **GitHub Marketplace 무료 Action 등록**(verified org·100 installs 선행 조건 확인) 후 Polar 유료 전환 연결.
4. **MCP/에이전트 루프**: 생존 mutant를 MCP 도구로 노출해 Claude Code가 스스로 재실행하는 흐름(경쟁 대비 해자).
5. **README에 self-hosted 러너 요구사항 1줄 추가**, 배지·지원 연락처 실제 값으로 교체.

---

## 8. 2026-12-04 업그레이드 — AI 노출·MCP·실측 벤치마크

이 보고서(§1~§7)는 2026-11-27 시점의 상태입니다. 그 뒤 다음이 추가·수정되었고, 상세는
`docs/benchmark-real.md`, `README.md`, `llms.txt`, `docs/agent-snippets.md`,
`docs/release-checklist-ko.md`에 반영했습니다.

- **실측 벤치마크**: `unjs/defu` PR #111(실제 커밋 `59d0f6a`→`4111333`)에서 실제 Stryker
  10.1.1로 실행. 패키지 전체 70.21% vs 변경 라인 **52.9%**(exit 1) → 생존 mutant 16개를
  겨냥한 테스트 6개 추가 후 **91.2%**(exit 0). 콜드 19초 / 웜 10초. 가짜 바이너리·합성
  리포트가 아닌 실제 로그만 사용.
- **Stryker 10 호환 수정**: `--configFile`(위치 인자로 변경), `--jsonReporterFile`
  (`jsonReporter.fileName`으로 이동) 대응. 버전 감지 + 오버레이 설정 + 재시도. 이전
  보고서 §6.2의 "실제 Stryker 실행은 하지 않았다" 항목은 해소됨.
- **MCP 서버**: `src/mcp.ts`, `mutantgate mcp` 서브커맨드, `mutantgate-mcp` bin.
  `mutantgate_scope`/`mutantgate_scan`(Free), `mutantgate_fix_prompt`(Pro, Ed25519/Polar
  라이선스 검증 시에만 프롬프트 반환). `server.json`(공식 레지스트리), `smithery.yaml`.
- **AI 노출 문서**: `llms.txt`, `docs/agent-snippets.md`(CLAUDE.md/AGENTS.md/Cursor/
  Claude Desktop/Codex 설정).
- **판매용 키**: 테스트 픽스처 키와 분리된 Ed25519 키 쌍 생성(`scripts/generate-signing-keys.mjs`),
  지문 `nAwvdnDh9cct1dzL`를 `src/license-key.ts`에 내장. 개인키는 저장소 밖 보관.
  (이전에는 내장 공개키가 테스트 픽스처와 동일해 누구나 라이선스를 위조할 수 있었음.)
- **테스트**: 128개 → **143개** (Stryker 10 호환 5, MCP 10 포함). `node --test` 경로
  글롭 문제로 `npm test` 스크립트와 CI를 수정.
