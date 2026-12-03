# MutantGate 댓글→DM 바이럴 퍼널 실행 패키지

**작성일:** 2026-11-29 (KST)
**모델:** `@maxjohnscn` 인스타그램 릴스 방식 — 문제 상황을 짚는 15~25초 숏폼 → 댓글에 키워드(`Repo`) → 자동 DM으로 링크+가이드 → 제품 안에서 유료 전환
**적용 대상:** `mvp/mutantgate/`
**산출물 성격:** 게시·발송 직전에 그대로 복붙하는 실행 문서. 한국어 설명 + 영문 원문 병기.
**하지 않은 것:** 외부 계정 연결, 실제 게시, DM 발송, ManyChat 가입. 이 문서는 준비물이며 실행은 럭키 님이 승인 후 진행한다.

---

## 0. 먼저 읽을 것 — 게시 전에 반드시 막아야 하는 3가지

이 퍼널은 **"댓글 → DM → 링크 클릭"의 3초 안에 404를 만나면 끝**이다. 조회수가 아무리 나와도 첫 링크가 죽어 있으면 두 번째 릴스는 올릴 기회조차 없다. 아래 3개는 콘텐츠 제작보다 먼저 처리해야 한다.

| # | 막는 것 | 현재 상태 | 해결 기준 |
| --- | --- | --- | --- |
| 1 | **GitHub 저장소 미공개** | 저장소 이름은 `luckystore1/mutantgate`로 확정되고 `@v1` 참조·릴리스 커밋·`v1.0.0`/`v1` 태그가 준비됐다. 공개 푸시는 저장소 생성 권한(Admin) 승인 대기이고, npm `mutantgate` 패키지는 미배포다 | 저장소 public + `v1` 태그 push + (`npx mutantgate`를 DM에 쓸 경우) npm publish 완료. **릴스 1편 게시 전 필수** |
| 2 | **Polar 실 링크 없음** | `polar.sh/mutantgate`, `PRO_URL` 상수 모두 placeholder | Polar 상품 3종 생성 후 실제 체크아웃 링크로 교체 (`src/render.ts`의 `PRO_URL`도 함께) |
| 3 | **인스타 계정 요건** | 이 작업에서 인스타 계정에 접근하지 않아 확인하지 않았다 | 비즈메타/크리에이터 계정 + "메시지 접근 허용" ON + ManyChat 연결. 개인 계정으로는 DM 자동화 불가 |

추가로 DM에 넣을 지원 이메일(`security@mutantgate.dev`)도 placeholder이므로 실제 주소로 바꾼다.

### 0-1. 숫자 규칙 (이 문서의 모든 대본·DM이 따르는 규칙)

`docs/launch-posts.md`의 톤 규칙(측정하지 않은 수치를 쓰지 않는다)을 숏폼에도 그대로 적용한다.

| 쓰는 숫자 (실측) | 값 | 출처 |
| --- | --- | --- |
| 데모 변경 라인 | `src/pricing.ts:5-6` (2줄) | `examples/demo/README.md` |
| 데모 diff 점수 | **33.3%** (변이 3개 중 1개 검출) | 같음 |
| 같은 파일 전체 점수 | **60.0%** | 같음 |
| 생존 mutant | `src/pricing.ts:5` EqualityOperator `>` → `>=`, `src/pricing.ts:6` BlockStatement → `{}` | 같음 |
| 생존 이유 | "no test checks the boundary at 20" | 같음 |

| 플랜 | 가격 | 포함 |
| --- | --- | --- |
| Free | $0 | diff 점수, 임계값 게이트, 콘솔/JSON, exit code, `--mutate-args` |
| Solo Pro | **$12/repo/월** 또는 **$99/repo/년** | PR 코멘트(생존 mutant 표) + Claude Code/Codex 수정 프롬프트 + private repo |
| Team | **$49/월** | 5 repo, 모노레포 profile, 정책 하한, block 강제 |
| Self-hosted | **$299/월** | 에어갭 서명 라이선스, GHES |
| 공개 저장소 | **Pro 기능 무료** ($0 라이선스 키) | `marketplace-copy.md` FAQ 8 |

> ⚠️ 브리프의 훅 "AI wrote 40 tests"의 **40은 훅용 숫자**다. 제품 문서 어디에도 없는 수치이므로 화면에 그대로 쓰면 안 된다. 두 가지 중 하나를 고른다.
> - **(권장) 숫자를 빼고 상황만:** `Your agent wrote the tests.` / `All green.` — 거짓말이 아니고 어디서나 통한다.
> - **실측으로 교체:** `2 lines changed. 3 bugs in. 1 caught.` — 데모 프로젝트의 실제 값과 정확히 일치한다.
>
> 대본·캡션·DM에는 **33.3% / 60.0% / $12 / $99 / 2줄 / 3개 중 1개**만 쓴다. 벤치마크 실행 시간, 설치 수, "몇 배 빨라짐" 같은 수치는 아직 측정값이 없으므로 쓰지 않는다.
>
> **"테스트 개수"와 "커버리지"를 말할 때의 함정 (중요)**
> - `128 tests`는 **MutantGate 자체 테스트 스위트**의 개수다. 시청자 저장소의 숫자처럼 쓰면 안 된다. 화면에는 `All tests passing` / `CI green`처럼 숫자 없이 쓴다.
> - "커버리지 100%"는 문서로 확인된 값이 아니다. 대신 **확인 가능한 사실**로 말한다: 데모의 생존 mutant 2건은 상태가 `Survived`(테스트가 실행은 했지만 잡지 못함)이고 `NoCoverage`(아예 실행 안 됨)가 아니다. → "**두 줄 모두 테스트가 지나갑니다. 다만 아무도 그 값을 단언하지 않습니다.**" 이 문장이 커버리지 주장보다 정확하고, 더 아프다.

---

## 1. 퍼널 전체 구조 (Comment-to-DM Funnel)

### 1-1. 한 장 요약

```
[트래픽]                    [의향 신호]            [가치 전달]                [제품 체험]              [전환]
Instagram Reels  ─┐
TikTok           ─┤   댓글 "GATE"          자동 DM 1               설치 5분                 Solo Pro
YouTube Shorts   ─┼─▶ (댓글 = 알고리즘     ─▶  저장소 링크      ─▶  내 저장소에서      ─▶  $12/월
X / Threads      ─┘   신호 + 의향 필터)        + 5줄 워크플로       33.3% 확인              $99/년
                                                 └─ Quick Reply ─▶ DM 2 (세팅/Pro)   └─ 생존 mutant = 통증
                                                                                          │
                                                                            [제품 내부에서 다시 판매]
                                                                            Free 실행 로그가
                                                                            "코멘트·프롬프트는 Pro" 안내
```

핵심은 **"DM이 광고가 아니라 배달"**이라는 점이다. MutantGate의 특성상 이 퍼널이 특히 잘 맞는 이유가 세 가지 있다.

1. **댓글 키워드가 곧 자격 증명이다.** "GATE"를 직접 타이핑한 사람은 이미 "CI 초록불을 못 믿는다"는 문제를 자각한 개발자다. 무작위 도달보다 DM 오픈율이 구조적으로 높다.
2. **제품이 스스로 통증을 만든다.** DM으로 받은 저장소를 5분 세팅하고 자기 PR에 돌리면, 그 자리에서 `33.3%`와 생존 mutant 2건을 본다. 그 순간이 "그래서 어떻게 고치지?"이고, 그 질문의 답이 정확히 Pro 기능(PR 코멘트 + 에이전트 수정 프롬프트)이다. **세일즈 메시지가 필요 없는 구조**다.
3. **두 번째 접점이 제품 안에 있다.** Free 모드 실행 로그는 Pro 기능을 요청하면 실패시키지 않고 사유와 가격 링크를 남긴다(`src/render.ts`). 릴스를 놓친 사람도 제품을 쓰는 순간 퍼널에 다시 들어온다.

### 1-2. 단계별 목표·지표

| 단계 | 사용자 상태 | 우리가 하는 일 | 성공 지표 | 어디서 보나 |
| --- | --- | --- | --- | --- |
| 0. 노출 | 스크롤 중 | 1초 훅 + 화면 텍스트만으로 이해되는 대비(✅ CI green / ❌ 33.3% caught) | 3초 유지율, 저장·공유 | 인스타 인사이트 |
| 1. 댓글 | "이거 뭐지" | 영상·캡션·고정 댓글 3곳에 동일 CTA(`GATE`) | 조회 대비 댓글률 | 인사이트 + ManyChat |
| 2. DM 도달 | 링크를 기다림 | DM 1: 저장소 + 5줄 워크플로 (한 블록) | 댓글 대비 DM 도달률 | ManyChat Insights |
| 3. 클릭 | 저장소를 봄 | README 최상단에 5분 퀵스타트 | DM 대비 링크 클릭 | GitHub referrer / 리다이렉트 |
| 4. 설치 | 자기 저장소에 돌림 | 1:1 답장으로 막힌 지점 해소 | 설치 시도 수 | DM 대화 로그 |
| 5. 전환 | 생존 mutant를 봄 | Pro 제안(코멘트+프롬프트) | 설치 대비 결제 | Polar |
| 6. 확장 | 팀에 공유 | Team $49 / Self-hosted $299 | repo당 좌석 확장 | Polar |

### 1-3. 채널별 변형 (전부 "댓글→DM"이 되지는 않는다 — 이게 중요하다)

| 채널 | 자동 DM 가능? | 이 퍼널에서의 역할 | 실행 방법 |
| --- | --- | --- | --- |
| **Instagram Reels** | ✅ ManyChat 공식 지원 | **주력.** 유일하게 완전 자동 | 댓글 트리거 → 비공개 답장 |
| **TikTok** | ✅ ManyChat 지원(DM 자동화) | 보조 주력. 릴스 소재 재활용 | DM 트리거(키워드 DM) 중심으로 구성 — 댓글→DM 자동화는 계정 등급·지역에 따라 제한이 있어 게시 전 테스트 필요 |
| **YouTube Shorts** | ❌ DM API 자체가 없음 | **검색 자산.** Shorts는 검색으로 오래 살아남는다 | 설명란 + **고정 댓글**에 `mutantgate.dev/gate`(리다이렉트) 링크. "DM 못 보내니 링크로" |
| **X** | ⚠️ 자동 답글은 사전 승인·옵트인 필요 | 개발자 밀도 최고, 도달은 낮음 | 게시 후 1시간 내 **수동** 답글+DM. 키워드 자동 답글 봇은 정책 위반 소지 |
| **Threads** | ❌ ManyChat 미지원 | 대화형 보조 | 답글에 링크 직접, 또는 프로필 링크 유도 |

> 실무 판단: **인스타 1개에 집중하고, 같은 영상을 TikTok·Shorts에 재업로드**한다. X는 릴스 링크를 올리는 용도가 아니라 **같은 훅을 텍스트 스레드로 다시 쓰는 용도**로 쓴다(§4-3). 다섯 채널을 동시에 자동화하려다 아무 데도 완성 못 하는 것이 이 퍼널의 전형적 실패다.

### 1-4. 퍼널 수치 — 계획용 가정 (측정값 아님, 4주 뒤 교체)

전환율은 아직 우리 데이터가 없다. 아래는 **의사결정용 가정**이며, 첫 4주 측정으로 반드시 교체한다.

| 단계 | 보수 | 기본 | 낙관 |
| --- | --- | --- | --- |
| 조회 → 댓글(키워드) | 0.5% | 1.0% | 1.5% |
| 댓글 → DM 도달 | 85% | 90% | 95% |
| DM → 저장소 클릭 | 25% | 35% | 50% |
| 클릭 → 설치 시도 | 8% | 15% | 25% |
| 설치 → 유료 | 1% | 3% | 5% |

이 가정으로 계산한 주간 시나리오 (기본값 기준):

| 주간 총 조회 | 댓글 | DM 도달 | 클릭 | 설치 | 월 결제 건수 | 월 현금(전부 $12/월 기준) | 월 현금(전부 $99/년 기준) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 50,000 | 500 | 450 | 158 | 24 | 3.1 | ~$37 | ~$305 |
| 200,000 | 2,000 | 1,800 | 630 | 95 | 12 | ~$147 | ~$1,215 |
| 1,000,000 | 10,000 | 9,000 | 3,150 | 473 | 61 | ~$740 | ~$6,100 |

*(주간 결제 건수 × 4.33. 연간 결제는 첫 달에 $99 전액이 들어오는 현금 기준이며, 이듬해 갱신 전까지 매출 인식은 다르다.)*

**이 표가 말하는 것 — 세 가지, 순서대로 중요하다.**

1. **주 5만 조회로는 아무 일도 일어나지 않는다.** 월 3건, $37. 릴스 "한 편 잘 터지면 되지"는 이 가격대에서 성립하지 않는다.
2. **1M/주는 목표가 아니라 상한이다.** 거기까지 가도 월 $740(월 구독 기준)이다. 이 표의 목적은 매출 낙관이 아니라 **어느 구간을 손대야 하는지**를 보는 것이다.
3. **설치→결제를 3%에서 5%로 올리는 것이 조회를 2배로 늘리는 것과 같은 효과**를 낸다(같은 조회에서 결제 1.67배). 그리고 그 구간은 **사람이 답장 한 줄 보내는 것**으로 움직인다 — 조회를 2배로 만드는 것보다 훨씬 싸다. 그래서 §5-4에 1:1 응대를 넣었고, 연간 $99를 먼저 제안하도록 §6-2에 순서를 정했다.

**이 퍼널의 진짜 산출물은 설치 수와 피드백이다.** 매출은 (a) 연간 $99 우선 제안, (b) 설치→결제 구간의 1:1 개입, (c) Team/자문 확장에서 나온다. 자동화는 문을 열고, 매출은 대화에서 난다.

---

## 2. ManyChat 세팅 (한국어 단계별)

### 2-1. 2026년 기준 플랜 (가격은 결제 국가에 따라 다름)

| 플랜 | 월 비용 | Active Contacts/월 | 채널 | 자동화 | 이 퍼널에서 |
| --- | --- | --- | --- | --- | --- |
| **Free** | $0 | **25** | 2 (IG·TikTok·Messenger·Telegram) | **동시 4개** | 첫 테스트용. 릴스 1편이 25명을 넘기면 부족 |
| **Essential** | $17/월 ($14 연간) | 250 | 2 | 무제한 | 초기 주 1~2편 운영에 현실적 시작점 |
| **Pro** | $39/월 ($29 연간) | 2,500 (+$0.05/초과) | 3 | 무제한 + 브로드캐스트·AI | 주 3편 이상, 댓글 수백 건 |
| Business | $99/월 ($69 연간) | 7,500 | 전체 | 팀 인박스 | 2인 이상 응대 시 |

- **Active Contact = 한 달에 한 번이라도 자동화로 상호작용한 사람 1명**(같은 사람이 여러 번 해도 1). 댓글 1건 = 연락처 1명이다.
- Free는 첫 메시지에 **"Powered by Manychat"** 문구가 붙는다(유료에서 제거).
- 초과분은 자동 결제된다: Pro $0.05/명. 5,000명이면 $29 + $125.
- **운영 규칙:** 예상 댓글 수의 2배를 커버하는 플랜을 쓴다. 댓글이 300개 예상이면 Essential(250)이 아니라 Pro.

### 2-2. 연결 절차

1. **인스타 계정을 전문 계정으로** 전환(설정 → 계정 유형 및 도구 → 전문 계정으로 전환 → 비즈니스 또는 크리에이터). 개인 계정은 ManyChat 연결 자체가 불가. 전문 계정은 비공개로 둘 수 없다.
2. 인스타 앱 → 설정 → **메시지 요청/메시지 컨트롤 → 연결된 도구 → "메시지 접근 허용" ON**. 이게 꺼져 있으면 DM을 읽지도 보내지도 못한다.
3. ManyChat 가입 → `Settings → Instagram → Connect`.
   - **Connect via Meta (권장)**: Meta Business Portfolio 연결 필요. 최신 기능(Follow-to-DM, CAPI) 지원.
   - **Connect via Instagram**: 가장 빠름, Facebook 페이지 불필요. 일부 고급 기능 제한 — 이 퍼널(댓글 트리거 + 비공개 답장)에는 충분하다. **처음엔 이걸로 시작해도 된다.**
   - **Connect via Meta Business Suite**: 페이지 관리자(Full Control) + Facebook 로그인 필요. 광고를 함께 돌릴 때.
4. 연결 후 ManyChat 우측 상단 Help → **Refresh permissions**를 한 번 눌러 권한을 갱신한다.
5. DM 인박스를 폰에 설치해 두고 알림을 켠다(§5-4의 수동 응대용).

### 2-3. 자동화 3개 구성

**① 메인: 댓글 → 비공개 답장** (Automations → New Automation)

| 순서 | 설정 | 값 |
| --- | --- | --- |
| 1 | Trigger | Instagram → **Post & Reel Comments** |
| 2 | 대상 게시물 | 첫 2주는 **"Next post or reel"** (앞으로 올리는 모든 릴스에 자동 적용) → 이후 성과 좋은 것만 Specific |
| 3 | 키워드 | Include certain words: `GATE`, `gate`, `Gate`, `REPO`, `repo` (대소문자 구분 여부는 게시 전 테스트로 확인) |
| 4 | 첫 노드 | Instagram → Send Message → **"Send as a Private Reply" 체크 (필수)** |
| 5 | 본문 | §5-1의 DM 1 원문 (텍스트 1블록) |
| 6 | 버튼 | Quick Reply 2개: `Send the workflow` / `What's Pro?` |
| 7 | 공개 답글 | 같은 자동화 앞단에 optional 공개 답글 1개 — §5-6 로테이션 문구 사용 |
| 8 | 후속 | Quick Reply 클릭 → 15~30분 지연 → DM 2-A(세팅) 또는 DM 2-B(Pro) |

**비공개 답장 노드의 하드 제약 (ManyChat 문서 기준)**
- 첫 노드는 **콘텐츠 블록 1개만** 가능(텍스트 또는 이미지 + 버튼/퀵리플라이).
- 사용자 입력, DM 리스트, 타이핑 지연, 동적 블록 **불가**. Next Step **불가**.
- 즉 **DM 1은 "한 덩어리"로 끝나야 한다.** 링크·워크플로·질문을 전부 여기 넣는 이유다.

**② 보조: DM으로 키워드를 보내는 사람** (Trigger: Instagram → Direct Message, 키워드 `GATE`) — 릴스를 보고 "댓글 대신 DM" 하는 사람이 은근히 많다. 같은 DM 1을 보낸다.

**③ 안전망: 그 외 모든 댓글** — 아무 댓글이나 달린 릴스에서 "GATE" 오타를 쓴 사람. Include 목록에 `GAT`, `GAET`, `GATES`까지 넣거나, 키워드 미일치 시 "Did you mean GATE? 👀" 퀵리플라이 1개만 보내는 보조 자동화. (이 보조 자동화는 Active Contact을 소모하므로 Free에서는 쓰지 않는다.)

### 2-4. 정책·스팸 주의 — 설계가 바뀌는 지점

| Meta 규칙 | 실제 의미 | 이 퍼널의 설계 반영 |
| --- | --- | --- |
| 전문 계정만 API 사용 가능 | 개인 계정 불가 | 비즈니스/크리에이터 계정으로 운영 |
| **상대가 먼저 반응해야** DM 가능 | 콜드 DM·팔로워 대상 일괄 DM 불가 | 댓글/DM 트리거만 사용. "팔로우하면 링크" 게이트 금지(팔로우 여부 검증 불가) |
| **댓글당 비공개 답장 1회, 댓글 후 7일 이내** | 첫 DM은 딱 한 번, 그 안에 링크를 다 담아야 함 | DM 1에 저장소+워크플로+버튼을 모두 포함. 라이브 방송 중 댓글은 방송 중에만 |
| **24시간 메시지 창** | 후속 메시지는 *상대가 반응한 뒤* 24시간 안에만 | **DM 2는 타이머로 안 나간다.** 퀵리플라이 클릭/답장이 창을 열어야 발송 가능 |
| 댓글 트리거는 게시물당 **첫 댓글만** | 같은 사람이 같은 릴스에 다시 써도 재발송 없음 | 릴스를 계속 새로 올려 접점을 늘린다(이게 콘텐츠 볼륨이 중요한 이유) |
| 스팸 판정 | 짧은 답·이모지만·동일 문구 반복이 위험 | 공개 답글은 최소한, 문구 3종 로테이션(§5-6) |
| 봇 고지(법령 요구 지역) | 캘리포니아·독일 등 | DM 1 첫 줄에 "automated message" 한 줄 (아래 옵션) |
| `Open website` 버튼은 opt-in 아님 | 링크 버튼은 창을 열지 않음 | **창을 열려면 Quick Reply를 써야 한다** |
| 광고성 문구·과장 금지 | "guaranteed", "10x faster" 류 | 실측 수치(33.3%/60.0%)와 한계(증거이지 보증 아님)만 말한다 |

> **가장 흔한 실수:** "30분 뒤 자동 후속 DM"을 예약해 두고 안 나간다고 놀라는 것. 30분 뒤에도 나가게 하려면 **DM 1에 퀵리플라이를 넣고, 상대가 누르게 만들어야** 한다. 그래서 DM 1의 마지막 줄이 "Which part do you want next?"인 것이다. 이 구조 자체가 전환 설계다.

### 2-5. 하루 10분 운영 체크리스트

- [ ] 밤새 쌓인 DM 중 **답장이 온 사람**에게 직접 한 줄씩(이게 매출이 나는 구간, §5-4)
- [ ] DM 발송 실패(수신 거부/제한) 건수 확인 → 많으면 DM 1 문구 길이를 줄인다
- [ ] Active Contact 사용률 확인(70/90/100% 알림)
- [ ] 스팸 경고·계정 제한 알림 확인
- [ ] 링크 클릭 수(리다이렉트 로그) 확인 → 0에 가까우면 링크가 죽었는지 즉시 점검

---

## 3. 릴스/숏폼 대본 2종 (각 15~25초, 영문)

### 3-1. 공통 제작 규격

| 항목 | 값 |
| --- | --- |
| 비율/해상도 | 9:16 / 1080×1920 |
| 길이 | 안 A 20초, 안 B 25초 (7초 이탈 방지가 목표) |
| 첫 프레임 | 소리 없이 읽히는 텍스트만. 썸네일이 곧 훅 |
| 자막 | **전부 번인**. 코드는 화면 중앙 60% 영역에만 |
| 폰트 | 고정폭(JetBrains Mono / SF Mono) 20pt 이상, 코드는 120% 확대 |
| 테마 | 다크 배경 + 초록(#22c55e)/빨강(#ef4444) 2색만 사용. 화면에 색이 3개를 넘으면 아무것도 안 읽힌다 |
| 오디오 | 트렌딩 사운드 볼륨 15~20% (VO 아래 깔기). 저작권 안전한 것만 |
| 화면 소스 | **`examples/demo/`만 사용.** 회사/고객 코드는 절대 노출 금지(블러 처리도 하지 말고 아예 다른 화면을 쓴다) |
| 고지 | 3~4초 지점에 작은 카드 `I built this · free tier` 또는 캡션 첫 줄. 훅이 오해를 만들지 않게 |

### 3-2. 안 A — 훅 강타형 (20초, 얼굴 없이 가능)

**목표:** 문제 자각 → 저장. 데모를 안 보여줘도 "내 PR도 저럴 것 같다"는 감정을 만든다.

| Time | 화면 (Visual) | 화면 텍스트 (On-screen) | 음성 (VO) |
| --- | --- | --- | --- |
| 0.0–1.2 | 검은 배경. 큰 흰 텍스트가 한 줄씩 타이핑 | `Your agent wrote the tests.` | — (무음) |
| 1.2–2.4 | 유지, 커서 깜빡임 | `All green.` | — (무음) |
| 2.4–3.2 | 하드 컷: 붉은 500 에러 로그가 흐르는 프로덕션 화면(모자이크) | `Prod still broke.` | "All green. Then this." |
| 3.2–6.0 | 터미널: 초록 체크와 `all tests passing` → 컷 → 빨강 `MutantGate: 33.3%` | `✅ CI green` / `❌ 33.3% caught` | "Passing isn't testing." |
| 6.0–9.0 | MutantGate 콘솔 출력을 천천히 팬(범위 `src/pricing.ts:5-6` 강조 박스) | `2 lines changed` | "Two lines changed in this PR." |
| 9.0–13.0 | 생존 mutant 표 줌인. `Survived` 두 줄에 빨간 밑줄 애니메이션 | `3 bugs injected` / `1 caught` | "Three injected bugs. The tests caught one." |
| 13.0–16.5 | 코드 클로즈업: `subtotal > 20 ? 5 : 8` — `>` 에 빨간 원, 옆에 `no test @ 20` 손글씨체 | `no test asserts the boundary at 20` | "Both lines run under test. Nobody asserts the boundary at 20." |
| 16.5–20.0 | CTA 카드: 저장소 아이콘 + `GATE` 큰 글씨, 화살표가 댓글로 내려감 | `Comment GATE` / `repo + 5-min setup` / `free, no account` | "Comment GATE. I'll send the repo and the five-minute setup. Free." |

**편집 노트**
- 0~3초는 **무음**이다. 소리 없이 읽히는 것만으로 훅이 성립해야 한다(피드의 80%가 음소거).
- 6~13초에서 콘솔 전체를 보여주지 말고 **`33.3%`, `Survived`, `src/pricing.ts:5` 세 곳만** 클로즈업. 나머지는 흐리게.
- 16.5초 CTA 카드는 3초 이상 유지(마지막 프레임이 루프 첫 프레임과 이어지면 재시청이 붙는다).
- VO는 20초에 약 45단어. **읽지 말고 말한다** — TTS를 쓸 경우 문장을 6개로 끊고 각각 따로 생성해 붙인다(호흡이 자연스러워진다).

### 3-3. 안 B — 데모 직관형 (25초)

**목표:** 저장 + 프로필 방문. "이 도구가 뭘 하는지"를 25초에 완전히 이해시킨다. 안 A보다 전환율이 높고 도달은 낮다.

| Time | 화면 (Visual) | 화면 텍스트 (On-screen) | 음성 (VO) |
| --- | --- | --- | --- |
| 0.0–2.0 | 코드 diff 클로즈업. `- return 5;` 빨강 / `+ const base = subtotal > 20 ? 5 : 8;` 초록 | `2 lines changed` | "Two lines. That's the whole PR." |
| 2.0–5.5 | 테스트 파일 스크롤: 전부 `shippingFee(100)` | `every test: subtotal 100` | "Every test uses the same input: subtotal 100." |
| 5.5–9.0 | 터미널: 테스트 통과 초록 체크 | `✅ all pass` | "They pass. Of course they do." |
| 9.0–13.0 | `npx mutantgate` 실행. 콘솔 출력이 올라가고 `33.3%` 에서 멈춤 | `MutantGate: 33.3%` | "So I mutated those two lines and asked what the tests would notice." |
| 13.0–17.0 | 생존 mutant 표. `>` → `>=` 하이라이트. 옆에 원본 코드의 경계값이 깜빡임 | `>` → `>=` **Survived** | "Change the boundary to greater-or-equal. Every test still passes. Nothing noticed." |
| 17.0–21.0 | Pro: PR 코멘트가 나타남 → `mutantgate-fix-prompt.md` 복사 → Claude Code에 붙여넣기 → `expect(shippingFee(20)).toBe(8)` 추가 | `survivor → fix prompt → agent` | "Pro turns each survivor into a task for your coding agent. It writes the missing test, not another happy path." |
| 21.0–25.0 | 재실행 콘솔 `100%` → CTA 카드 | `Comment GATE` / `repo + 5-min setup` | "Comment GATE and I'll send the repo and the setup. Free tier works without a key." |

**편집 노트 (안 B 전용)**
- 21초의 재실행 화면은 **실제로 녹화한 것만** 쓴다. 아직 에이전트가 쓴 테스트로 게이트를 통과시키는 실측을 안 했다면, 그 컷은 빼고 `fix prompt` 파일이 생성되는 장면에서 끊는다. (지금 상태로는 이 컷을 **촬영 전에 한 번 실제로 돌려보고** 성공하면 넣는다 — 안 되면 안 A를 쓴다.)
- **2~5초는 촬영 전에 사실로 만들어야 한다.** 현재 `examples/demo/`에는 테스트 파일이 없다(`pricing.before.ts` / `pricing.after.ts` / 리포트만 존재). "모든 테스트가 subtotal 100만 쓴다"는 장면을 찍으려면 데모 저장소에 그 테스트 파일을 실제로 추가해 두어야 한다. 추가하지 않을 거면 VO를 "the tests that came with this PR never touch the new branch"로 낮춘다(이 표현은 데모 README의 서술과 일치한다).
- 2~5초 화면 모서리에 `demo` 라벨을 작게 붙인다.
- 9초의 `npx mutantgate`가 아직 npm 미배포라면 `node dist/src/cli.js` 또는 `npx github:luckystore1/mutantgate`로 찍는다. **화면에 찍힌 명령은 반드시 실제로 동작하는 것이어야 한다.**

### 3-4. 제작 방식 비교

| | 얼굴 노출 버전 | 노페이스(화면 녹화 + AI 음성/자막) |
| --- | --- | --- |
| 제작 시간 | 40~60분 (조명·재촬영) | 20~30분 |
| 신뢰 | 높음 — "만든 사람이 말한다" | 화면이 증거라 코드 신뢰는 충분 |
| 확장성 | 주 2편이 한계 | 주 4~7편 가능 |
| 이 퍼널 적합도 | **안 B에 적합** (데모 설명에는 얼굴이 도움) | **안 A에 적합** (훅 → 데이터 대비는 화면만으로 완결) |
| 리스크 | 표정·말투가 제품 인상이 됨 | AI 음성이라는 지적 → 자막을 충분히 잘 쓰면 무의미 |

**권장 조합:** 안 A는 노페이스로 주 3편, 안 B는 얼굴 30초 인트로 + 화면 녹화로 주 1편. 첫 4주는 **안 A만** 돌려 훅을 검증하고, 반응 좋은 훅 1개를 안 B로 확장한다.

**노페이스 제작 파이프라인**
1. OBS 또는 CleanShot X로 1920×1080 코드 화면 녹화(다크 테마, 폰트 22pt, 창 크기 고정).
2. CapCut/Descript에서 9:16으로 리프레임. 코드는 **세로 중앙 60%** 안에만 두고, 위아래는 텍스트 카드 영역으로 비워 둔다.
3. VO는 ElevenLabs 등으로 문장 단위 생성 → 각 문장을 컷 경계에 맞춘다(TTS는 문장부호에서 끊는다).
4. 자동 자막 → **전부 수동 교정**. 코드 식별자(`subtotal`, `mutantgate`)가 자동 자막에서 깨지면 신뢰가 즉시 떨어진다.
5. 내보내기 전 3초/10초/17초 프레임을 정지화면으로 보고 "이 한 장만 봐도 이해되는가"를 확인.

### 3-5. 훅 라이브러리 — 4주 캘린더 (12편)

같은 훅을 반복하지 않는다. 각 훅은 안 A 구조(훅 → 대비 → 증거 → CTA)에 그대로 끼워 넣을 수 있다.

| 주 | 월 | 수 | 금 | 비고 |
| --- | --- | --- | --- | --- |
| 1주 | 1. `Your agent wrote the tests. All green.` | 2. `All green. Two behaviours nobody asserts.` | 3. `CI green on a PR that deleted the only check that mattered.` | 훅 3종 A/B 테스트. 같은 날 재업로드 금지 |
| 2주 | 4. `The Stryker number that lies to reviewers.` (60% vs 33.3%) | 5. `I let Claude write tests for a pricing rule. It tested one branch.` | 6. `Review this diff: 2 lines, 3 bugs, 1 caught.` | 안 B 데모 1편 포함 |
| 3주 | 7. `"Add tests" is not a task you can give an agent.` | 8. `A full mutation run is 20–40 minutes. That's why nobody gates PRs with it.` | 9. `A gate that fails the build on 2 changed lines.` | 제품 메커니즘 설명 구간 |
| 4주 | 10. `What a reviewer actually needs: 4 line numbers.` | 11. `Equivalent mutants: the bugs that will never die.` (정직성 콘텐츠) | 12. `Free vs $12: what you're actually buying.` | 11번은 반드시 "한계"를 말한다 — 개발자 신뢰의 핵심 |

**운영 원칙**
- 4주 뒤 **조회 대비 댓글률 상위 2개**만 남기고 나머지 형식은 버린다.
- 11번 같은 "한계/정직" 콘텐츠를 4편에 1편 넣는다. 이 카테고리에서 과장은 즉시 댓글로 반박당한다.
- 모든 릴스에 `GATE` CTA를 넣되, **첫 댓글은 본인이 직접 달아** CTA를 한 번 더 노출한다(§4-6).

---

## 4. 게시용 영문 캡션 & 해시태그

### 4-1. Instagram Reels (안 A 기준)

```text
Your agent's tests pass. That is not the same as testing.

Two lines changed in this PR. I mutated them: 3 bugs injected, 1 caught.
Diff mutation score: 33.3%. The same file scores 60% as a whole.

Both lines are executed by the tests. Nobody asserts them. The boundary at subtotal > 20 had no test at all — change > to >= and the suite stays green while the fee is wrong.

Mutation testing is the standard way to catch this: change the code, see if any test notices. The problem was always runtime — a full mutation run is 20–40 minutes, so nobody puts it on a pull request. MutantGate mutates only the lines a PR changed, so it runs in review time.

Comment "GATE" and I'll DM you the repo + the 5-minute GitHub Action setup. Free tier needs no account and no key.

I built this. The free tier is a real gate; the PR comment and the agent fix prompt are $12/repo/month (or $99/year). Public repos get the Pro features free.

No magic: mutation score is evidence, not proof. Equivalent mutants survive forever, and only changed lines are mutated.
```

대안 오프닝(안 B용):

```text
Two lines. Three bugs. One test caught.
```

### 4-2. Threads

```text
Your agent wrote the tests. CI is green. That doesn't mean the tests assert anything.

I mutated the 2 lines this PR changed: 3 injected bugs, 1 caught — 33.3%. Same file scores 60% overall. Both lines are executed by the tests — nobody asserts them.

The untested thing was a boundary (subtotal > 20). Change it to >= and every test still passes.

Mutation testing finds this. It was too slow for PRs (20–40 min full repo), so I scoped it to the diff. Built it, it's open source: comment GATE and I'll send the repo + 5-min setup. Free tier, no key.
```

### 4-3. X (thread, 3개)

```text
Tweet 1
Your agent's tests pass.

That is not the same as testing.

I mutated the 2 lines this PR changed: 3 bugs, 1 caught. 33.3%.

Both lines are executed by the tests. Nobody asserts them.

Comment "GATE" and I'll send the repo + 5-min setup (open source, free tier).
```

```text
Tweet 2
Why it happens: an agent asked to "add tests for the new fee logic" writes 3 assertions on the happy path and leaves the boundary at subtotal > 20 alone.

Change > to >= and the suite stays green. The bug ships.
```

```text
Tweet 3
Mutation testing catches exactly that, but a full run is 20–40 min on a real TS repo, so it never gates a PR.

MutantGate mutates only the changed lines. 2 lines in, 33.3% out, in review time.

Free tier is a real gate. The PR comment + agent fix prompt are $12/repo/mo.
```

- 링크는 **1번 트윗의 답글**에 넣는다(본문 링크는 도달을 깎는다).
- X에서는 해시태그를 쓰지 않는다.

### 4-4. YouTube Shorts / TikTok

```text
Title: Your agent's tests pass. That's not testing. (33.3%)
```

```text
Description:
Two changed lines, three injected bugs, one caught — a 33.3% diff mutation score on a PR whose CI was fully green. The same file scores 60% overall; the missing test was a boundary at subtotal > 20.

MutantGate mutation-tests only the lines a pull request changed, so the run fits in review time.

Repo + 5-minute setup: mutantgate.dev/gate
Free tier: no account, no key. Pro ($12/repo/mo): PR comment + agent fix prompt.

I built it. Mutation score is evidence, not proof — read the survivor list, don't chase 100%.
```

> Shorts는 설명란 링크가 클릭되지 않는다. **고정 댓글에 같은 링크**를 반드시 따로 달고, 영상 마지막 프레임에도 `link in pinned comment`를 넣는다.

### 4-5. 해시태그 세트 (인스타 전용, 8~10개)

```text
#mutationtesting #typescript #githubactions #codingagents #claudecode #codex #devtools #softwareengineering #testing #aiagents
```

- 대형 태그(`#programming`, `#javascript`)만 쓰면 노출이 안 되고, 소형만 쓰면 도달이 없다. 위처럼 **중형 4 + 소형 4 + 제품 관련 2**로 섞는다.
- 매 편 같은 세트를 쓰지 말고 3세트를 돌린다(같은 태그 반복은 스팸 신호).

### 4-6. 고정 댓글 / 첫 댓글 (게시 직후 본인이 직접)

```text
Comment GATE and the bot DMs you the repo + the 5-min setup. (Free tier, no key.)
```

- 영상 CTA + 캡션 CTA + 첫 댓글 CTA = 3중 노출. ManyChat의 댓글 트리거는 **첫 댓글만** 반응하므로, 본인 댓글은 트리거되지 않게 키워드를 소문자로 쓰거나 `G A T E`로 띄운다(자동화 테스트로 확인).
- 인스타 댓글의 링크는 **클릭되지 않는다**(복사만 가능). 그래서 고정 댓글에는 `link in bio` 또는 "DM me GATE"를 쓰고, 진짜 링크는 프로필(링크 1개)과 DM에 둔다.
- 고정 댓글은 나중에 링크가 바뀌었을 때 **수정할 수 있는 자리**다. 프로필 링크와 고정 댓글 문구를 같은 날 함께 바꾼다.

---

## 5. 자동 DM 시퀀스 (복붙용 영문 템플릿)

### 5-1. DM 1 — 즉시 발송 (비공개 답장, 한 블록)

> ManyChat 비공개 답장 노드의 제약(블록 1개, 퀵리플라이 가능)에 맞춰 **한 덩어리**로 작성했다. 인스타 DM은 서식이 없으므로 코드 들여쓰기가 줄바꿈으로 깨질 수 있다 — 아래 YAML은 4줄로 압축했고, 전체 워크플로는 README로 안내한다.

```text
Hey — thanks for commenting GATE 👋

Repo: github.com/luckystore1/mutantgate

Mutation-tests ONLY the lines your PR changed. You get a score + the list of injected bugs your tests didn't catch. Demo: 33.3% on 2 changed lines, while the same file is 60% overall.

5-min setup:
1) npm i -D @stryker-mutator/core @stryker-mutator/vitest-runner
2) npx stryker init
3) In your PR workflow:
- uses: actions/checkout@v4
  with: { fetch-depth: 0 }
- uses: luckystore1/mutantgate@v1
  with: { threshold: '70' }

Free tier: no key, no account. fetch-depth: 0 is the step everyone misses.

Which part next?
```

**Quick Reply 2개:** `Send the full workflow` / `What's Pro?`

**변형 (봇 고지가 필요한 지역/광고 계정용 첫 줄 대체)**
```text
Hey — this is an automated reply to your GATE comment. You're talking to a bot; a human (me) answers anything else 👋
```

**길이 조절 규칙:** DM 발송 실패가 늘면 3번(워크플로)을 빼고 `Send the full workflow` 버튼으로만 남긴다. **링크와 첫 문장은 절대 빼지 않는다.**

### 5-2. DM 2-A — `Send the full workflow` 클릭 시 (창 열림 → 즉시/15분 지연)

```text
Full workflow 👇 (indentation matters in YAML)

name: Mutation gate
on: pull_request

permissions:
  contents: read
  pull-requests: write   # only for the PR comment (Pro)

jobs:
  mutantgate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0     # MutantGate needs the merge base
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - uses: luckystore1/mutantgate@v1
        with:
          threshold: '70'
          mode: block

Two things that bite people:
• fetch-depth: 0 — without the merge base there's no diff, and it refuses to score instead of reporting a fake 100%.
• Only changed lines are mutated. A PR that touches only tests says "no mutants in scope". That's expected.

Stryker must be installed in YOUR repo (step 1 above) — MutantGate orchestrates it, it doesn't bundle it.

Paste your first run's output here and I'll read it.
```

### 5-3. DM 2-B — `What's Pro?` 클릭 시 (창 열림 → 즉시)

```text
The part Free doesn't do.

Free gives you the score and the survivor list — in the CI log.
Pro does two things:

1) One PR comment per PR: the score + the surviving mutants with file:line, updated in place on every push. A reviewer sees it in five seconds without opening logs.

2) An agent fix prompt. One survivor = one task, written for Claude Code / Codex. Actual output, excerpted:

"# MutantGate fix prompt
Mutation testing found 2 mutant(s) inside the lines changed by origin/main...HEAD that your test suite does not catch. A surviving mutant is a small, mechanical change to the production code that keeps every existing test green — in other words, a behaviour that is currently untested. (…)
Add or strengthen a unit test that fails when the mutation is applied and passes with the original code. Assert on observable behaviour, not on implementation details. (…) If a mutant is equivalent, say so explicitly instead of writing a test for it."

That's the difference between "your tests are weak" and "here are the two tests to write".

The prompt file is `mutantgate-fix-prompt.md`; the same run also produces the PR comment with the score and the survivor table.

$12/repo/month, or $99/year (two months free).
Public repos: Pro features are free — request a $0 license key.

→ polar.sh/mutantgate
```

**Button:** `See pricing` (URL) — 이 버튼은 opt-in이 아니므로 **이 메시지 자체가 이미 열린 창 안에서만 나간다.** 즉 이 메시지 뒤에는 아무것도 기대하지 않는다.

### 5-4. DM 3 — 사람이 직접 (가장 중요한 메시지)

자동화가 아니라 **럭키 님이 직접** 보낸다. 이 구간이 설치율과 첫 결제를 만든다. 하루 10분이면 20~30명까지 가능하다.

**A. 설치했다는 신호(저장소 스타/포크, "works" 답장) → 1일 이내**
```text
Nice — what did it say on your repo? Score + survivor count is enough.

If you paste the survivor table I'll tell you which ones are real and which are equivalent. That part is genuinely faster with a second pair of eyes.
```

**B. "설치했는데 0%/no mutants" 라고 할 때**
```text
That usually means the diff had no mutable lines — tests, types, generated files, or a rename. Check the run's "Scope:" line; it prints the exact path:line ranges Stryker was given. If you paste it, I'll tell you what it picked up.
```
(이건 문서에 근거가 있는 답이다 — `verdict: no-mutants`, `scope` 출력.)

**C. "생존 mutant가 이해 안 됨" → Pro 제안을 자연스럽게**
```text
That's the whole point of the tool: `>` → `>=` survived because no test sits on the boundary at 20. Write `expect(shippingFee(20)).toBe(8)` and it dies.

Doing that for 4 survivors by hand is where people quit — the Pro prompt writes those 4 tasks for your agent in one shot. $12/repo/mo, cancel anytime. Want me to run your survivor table through it so you can see the output first?
```
> "Want me to run it" 은 **실제로 해줄 수 있어야** 한다. Pro 라이선스로 그 저장소 1회 실행 → 코멘트/프롬프트를 보여주는 것은 가능하고, 이게 가장 강한 전환 장치다. 단, 상대 코드가 오간다는 점을 먼저 말하고 동의를 받는다.

**D. 무응답(창 닫힘) 처리**
- 창이 닫혔으면 **DM을 다시 보내지 않는다**(정책상 불가, 시도하면 스팸 신호).
- 대신: ① 다음 릴스에서 같은 소재를 다른 훅으로 다시 다룬다 ② 그 릴스에 다시 댓글을 달면 새 창이 열린다 ③ 공개 답글로 "DM 확인해 주세요" 한 줄(문구 로테이션).

### 5-5. 저장 답장(Quick Reply) 세트 — 반복 질문 6개

| 질문 | 답 (영문, 그대로 발송) |
| --- | --- |
| "Is this just Stryker?" | "It orchestrates Stryker and decides *what* to mutate (only the diff), then filters the report to the changed spans so the score answers the review question. Stryker's incremental run still reports a package score — that's the number that misleads reviewers." |
| "Why is my score lower than the Stryker log?" | "Different questions. The log is everything it ran (including reused incremental results); MutantGate scores only mutants inside this PR's changed lines. Demo: 60% file vs 33.3% diff." |
| "Does my code leave GitHub?" | "No. Diff, source, mutants and report stay on your runner. The only outbound call is Polar license validation (key + org id). Self-hosted can run fully offline with a signed license." |
| "Python / Go / Java?" | "TypeScript/JavaScript only right now (StrykerJS). Python/Go/Java are roadmap, not shipped." |
| "How long does it add to CI?" | "Only the tests covering the changed lines, bounded by diff size. First run is slower (cold incremental cache). 900s hard timeout by default; a timeout is reported as a warning, not a fake score." |
| "Is a high score a guarantee?" | "No. It samples behaviours — equivalent mutants never die and 100% is a bad goal. The useful output is the survivor list: each entry is a behaviour nobody asserts." |

이 6개는 `marketplace-copy.md` FAQ 8개를 DM 길이로 줄인 것이다. **제품 문서와 다른 말을 하지 않는 것**이 이 퍼널의 신뢰를 지킨다(특히 "증거이지 보증 아님", "TS/JS만", "코드는 러너를 떠나지 않음" 세 가지는 축약하지 않는다).

### 5-6. 공개 답글 로테이션 3종 (스팸 회피)

댓글 트리거 자동화에서 공개 답글을 켜면 릴스 댓글 수가 올라가 노출에 유리하다. 다만 **같은 문구를 반복하면 스팸으로 분류**되므로 3개를 돌린다. ManyChat에서 문구를 2주마다 조금씩 바꾼다.

```text
1) Sent 📩 check your DMs
2) In your inbox — repo + setup. Reply if it doesn't arrive.
3) DMed you. Setup is 3 steps, the README has the full workflow.
```

- 공개 답글은 **모든 댓글에 달지 않는다.** ManyChat의 댓글당 답글은 정책상 1회이고, 짧은 답·이모지만 있는 답글이 반복되면 계정 신호가 나빠진다. 볼륨이 큰 날은 공개 답글을 끄고 DM만 보낸다(DM은 창이 열리지 않아도 첫 1회는 나간다).
- "DM 확인해 주세요"를 공개 답글로 남기는 것은 **요청함으로 간 사람**에게만 쓴다(전부에게 쓰면 스팸).

---

## 6. 전환 설계 — Polar 연결

### 6-1. 링크 구조와 유입 구분

Polar 체크아웃 링크는 쿼리 파라미터 `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `reference_id`를 받아 세션 → 주문 → 구독 metadata로 복사한다. 즉 **채널·영상별 매출 귀속이 링크만으로 가능하다.**

```text
https://polar.sh/mutantgate?utm_source=instagram&utm_medium=reel&utm_content=hookA&utm_campaign=gate-funnel
https://polar.sh/mutantgate?utm_source=instagram&utm_medium=dm&utm_content=dmb-pro
```

repo·README 쪽(제품 내부 유입)은 GitHub referrer로만 보이므로, 가능하면 **자체 리다이렉트 1개**를 둔다.

```text
mutantgate.dev/gate?src=ig  →  302  →  github.com/luckystore1/mutantgate?utm_source=instagram
```

이렇게 하면 ① 채널별 클릭 수를 로그로 세고 ② 링크를 바꿀 때 릴스를 다시 올리지 않아도 된다(고정 댓글만 수정). **이 리다이렉트가 없으면 DM→클릭 단계가 영원히 안 보인다.**

### 6-2. 제시 순서 (가격을 말하는 순서가 전환율을 바꾼다)

1. **Free가 진짜 게이트라는 것** — "no key, no account, it fails your build". 무료가 장난감이 아님을 먼저 못 박는다.
2. **public repo는 Pro 기능 무료** — 오픈소스 개발자에게 가장 강한 한 줄. 여기서 "그럼 왜 돈을 내지?"가 아니라 "이 사람은 착하게 만들었다"가 남는다.
3. **$12/월 또는 $99/년** — 월 가격을 먼저 말하고 연간을 붙인다. $12는 "커피 두 잔"이 아니라 **"리뷰어가 로그를 안 열게 되는 값"**으로 프레이밍한다.
4. **Team $49 / Self-hosted $299** — DM에서 팔지 않는다. PR 코멘트를 팀이 보기 시작하면 먼저 물어보는 쪽이 팀이다.

### 6-3. Pro 제안 타이밍 3곳 (전부 이미 구현돼 있다)

| 위치 | 무엇이 보이나 | 확인 |
| --- | --- | --- |
| DM 2-B (`What's Pro?` 버튼) | 가격 + Polar 링크 | 이 문서 |
| **Free 실행 로그 마지막 줄** | "Free mode: … PR comments, agent fix prompts … need Pro ($12/repo/month, $99/repo/year)." + `PRO_URL` | `src/render.ts` |
| **Free 모드 PR 코멘트** | 생존 mutant 첫 몇 개 + "Pro adds the agent fix prompt that turns each survivor into a test task" | `src/render.ts` (`freeFallback`) |

> `PRO_URL`은 `src/render.ts`에 하드코딩된 placeholder다. 실제 Polar 링크로 바꾸는 것을 **Polar 상품 생성 직후 첫 작업**으로 잡는다. 안 바꾸면 제품 내부 퍼널이 전부 404로 끝난다.

---

## 7. 측정

### 7-1. 주간 기록 시트 (CSV 컬럼)

```text
week,platform,reel_id,hook_text,views,likes,saves,shares,comments,dm_delivered,
dm_failed,repo_clicks,installs_reported,pro_clicks,checkouts,purchases,revenue,note
```

- `repo_clicks`: 리다이렉트 로그(`src=ig` 등)로 센다.
- `dm_delivered` / `dm_failed`: ManyChat Insights.
- `installs_reported`: 사람이 답한 설치 건수 + GitHub 스타 증가분(대략치로만).
- `purchases` / `revenue`: Polar 대시보드(UTM별).

### 7-2. 판단 기준 (4주 뒤)

| 지표 | 계속할 조건 | 접을 조건 | 그때 할 일 |
| --- | --- | --- | --- |
| 조회 대비 댓글률 | ≥ 0.8% | < 0.3% 3편 연속 | 훅이 아니라 **CTA 위치** 문제 — 마지막 3초를 2초로 줄이고 첫 프레임에 GATE 노출 |
| 댓글 → DM 도달 | ≥ 85% | < 70% | 메시지 길이 축소, 워크플로 제거, 계정 제한 여부 확인 |
| DM → 클릭 | ≥ 25% | < 10% | 링크 죽음 / 저장소 첫 화면 문제(README 최상단이 데모 숫자여야 함) |
| 클릭 → 설치 | ≥ 8% | < 3% | 5분 세팅이 실제로 5분인지 직접 재현. 초과하면 DM 2-A를 단계별로 쪼갠다 |
| 설치 → 결제 | ≥ 1% | 0건 (설치 30건 이상일 때) | 1:1 응대(§5-4)를 먼저 늘린다. 자동화로는 안 되는 구간 |

### 7-3. 이 퍼널의 병목은 조회수가 아니다

§1-4의 계산대로, **주 100만 조회**라는 극단적 도달을 만들어도 월 결제는 61건, 월 구독 기준 월 $740이다. 조회를 두 배로 만드는 비용보다, 아래 네 가지가 싸다. 우선순위는:

1. **설치 → 결제 구간의 1:1 대화**(럭키 님이 직접, 하루 10분) — 여기가 10배 차이를 만든다.
2. **연간 $99 우선 제안** — 같은 결제 1건에서 첫 달 현금이 8배($12 → $99)다. 월 구독을 먼저 팔 이유가 없다.
3. **공개 저장소 $0 라이선스** — 별·설치가 쌓이면 다음 릴스의 신뢰가 된다(도달보다 전환에 먼저 작용).
4. 그다음에 콘텐츠 볼륨.

---

## 8. 리스크·정책 체크

| 리스크 | 내용 | 대응 |
| --- | --- | --- |
| **Meta 스팸/계정 제한** | 동일 문구 반복, 짧은 답, 과도한 발송 → 계정 제한 | 공개 답글 최소화(3종 로테이션), DM 1 문구 2주마다 미세 수정, 발송량을 갑자기 10배로 늘리지 않기 |
| **DM 미도달** | 수신 거부/제한 계정, 미팔로우 계정의 요청함 | DM 실패율을 주간으로 보고, 실패가 많으면 고정 댓글·프로필 링크로 우회. **실패를 반복 재시도하지 않는다**(즉시 제한 사유) |
| **"자동화 계정" 인상** | 톤이 딱딱하면 사람이 답하지 않는다 | DM 1은 반말·이모지 1개 수준의 개발자 말투, DM 2부터는 내가 쓴 것처럼. 1:1 답장은 반드시 사람이 |
| **과장·표시광고** | "guaranteed", "10x", "100% bug-free" | 금지. 실측(33.3%/60.0%)과 한계 문장만. **내가 만든 제품임을 캡션에 명시**(이미 반영) |
| **국내 게시 시 경제적 이해관계 표시** | 본인 제품 홍보 | 캡션 첫 문단 또는 고정 댓글에 "제가 만든 도구입니다" 표기. 영어 캡션에도 `I built this.` 유지 |
| **코드 노출** | 화면 녹화에 타사·고객 코드 | `examples/demo/`만 사용. 사내 저장소 화면은 절대 촬영 금지 |
| **AI 음성** | 합성 음성 고지 | 얼굴 없는 TTS는 오해 소지가 낮지만, 플랫폼이 라벨을 요구하면 그대로 붙인다 |
| **제품 문서와의 불일치** | DM에서 "5분"이라 했는데 실제 15분 | **직접 재현해서 시간을 잰다.** 10분 넘으면 문구를 "5-minute setup (10 if Stryker isn't installed yet)"로 수정 — 이 한 줄이 환불·불만을 막는다 |

---

## 9. 실행 순서

**D-3 (게시 3일 전)**
- [ ] 저장소 public + `v1` 태그 + (필요 시) npm publish → **`uses: luckystore1/mutantgate@v1`이 실제로 도는지 워크플로 1회 실행으로 확인**
- [ ] Polar 상품 3종(Solo Pro / Team / Self-hosted) 생성 + 체크아웃 링크 확보 + `src/render.ts`의 `PRO_URL` 교체
- [ ] 리다이렉트 `mutantgate.dev/gate?src=` 5개(ig/tt/yt/x/th) 준비
- [ ] README 최상단 5분 퀵스타트가 영문으로 완결되는지 확인(DM에서 여기로 보낸다)

**D-2**
- [ ] 인스타 전문 계정 + 메시지 접근 허용 + ManyChat 연결
- [ ] 자동화 ①(댓글 트리거) 구축 → 테스트 계정으로 댓글 → DM 수신 → `Send the full workflow` 클릭 → DM 2-A 수신까지 **전 구간 1회 통과**
- [ ] 테스트 계정으로 `What's Pro?` 경로도 통과
- [ ] Free 플랜으로 시작(25명) — 첫 릴스는 댓글 25개 이하로 예상되는 규모에서 테스트

**D-1**
- [ ] 안 A 촬영·편집 완료, 첫 프레임 정지화면 검토
- [ ] 캡션·해시태그·고정 댓글 문구 준비
- [ ] `5분 세팅`을 직접 스톱워치로 재현 → DM 문구 확정

**D-Day**
- [ ] 인스타 게시 → 1시간 내 첫 댓글(본인) → DM 인박스 대기
- [ ] 2시간 뒤 같은 영상 TikTok 재업로드, 3시간 뒤 Shorts(고정 댓글 링크)
- [ ] 저녁에 X 스레드(§4-3) — 링크는 답글에

**D+1 ~ D+7**
- [ ] 매일 10분: 답장 온 사람 1:1 응대(§5-4), 실패 DM 확인
- [ ] 3일째: 지표 1차 점검 → 댓글률 0.3% 미만이면 훅 교체
- [ ] 7일째: 안 A/B 비교 후 다음 주 훅 3개 확정
- [ ] ManyChat 플랜 조정(Active Contact 70% 도달 시 상향)

**D+30**
- [ ] §7-2 표로 계속/중단 판단
- [ ] 상위 훅 2개만 남기고 형식 고정
- [ ] 설치자 중 5명에게 인터뷰 요청(가장 빠른 제품 개선 입력)

---

## 10. 남은 빈칸 (문서상 placeholder — 실제 값으로 교체)

| 항목 | 현재 | 교체 시점 |
| --- | --- | --- |
| `github.com/luckystore1/mutantgate` | 이름 확정, 공개 푸시 대기 | 게시 전 |
| `polar.sh/mutantgate`, `PRO_URL` | placeholder | Polar 상품 생성 직후 |
| `mutantgate.dev/gate` | 미구현 | D-3 |
| `security@mutantgate.dev` | placeholder | DM에 지원 주소를 넣을 경우 |
| npx 패키지명 | 미배포 | 화면 녹화 명령 확정 시 |
| "5-min setup" 실제 소요 시간 | 미측정 | D-1 스톱워치 측정 |
| 안 B의 21초 "100% 재실행" 컷 | 미검증 | 촬영 전 실제 실행으로 확인. 실패 시 컷 제외 |
| 안 B의 테스트 파일 화면 | `examples/demo`에 테스트 파일 없음 | 촬영 전 추가하거나 VO를 낮춘다(§3-3 편집 노트) |
| ManyChat TikTok 댓글→DM 지원 범위 | 계정/지역별 차이 | TikTok 게시 전 테스트 |

---

### 부록 A. 한 화면 요약 (출근길에 보는 것)

```text
1. 20초 릴스: 훅(무음 3초) → ✅/❌ 대비 → 생존 mutant → "Comment GATE"
2. 댓글 GATE → ManyChat이 5초 내 DM 1 (저장소 + 5줄 + 퀵리플라이 2개)
3. 버튼 클릭 → 24시간 창 열림 → DM 2 (세팅 또는 Pro)
4. 설치 → 자기 저장소에서 33.3% 확인 → 생존 mutant = 통증
5. 사람이 직접 한 줄: "생존 mutant 표 보내주면 뭐가 진짜인지 봐줄게"
6. Pro $12/월 또는 $99/년 → Polar (UTM으로 채널 귀속)
7. 4주 뒤: 상위 훅 2개만 남긴다
```
