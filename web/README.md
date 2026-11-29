# Offorby web

대한민국 대통령·국회의원 목록과 평판등급(준비 중)을 보여주는 Next.js(App Router) + Tailwind 앱. Vercel 배포 루트.

## 실행

```bash
npm install
npm run dev     # http://localhost:3000
npm run lint
npm run build
```

## 환경변수

로컬은 `web/.env.local`, 운영은 Vercel 환경변수에 둔다. 값은 커밋하지 않는다.

| 이름 | 용도 |
| --- | --- |
| `GCP_PROJECT` | BigQuery 프로젝트 ID. 없으면 개발용 예시 데이터(`lib/sample.ts`)로 렌더한다. |
| `BQ_DATASET` | 데이터셋 이름(기본값 `offorby`). |
| `GCP_SA_KEY` | 조회용 서비스계정 JSON 문자열. 서버에서만 읽는다. |
| `REVALIDATE_SECRET` | `POST /api/revalidate` 호출용 토큰(`Authorization: Bearer ...`). |

## 구조

- `app/` — 홈(목록·검색), `members/[code]`(상세), `methodology`(산정 방법), `api/revalidate`.
- `components/` — `MemberExplorer`(목록 필터·정렬, 클라이언트), `ReputationBadge`.
- `lib/data.ts` — BigQuery 조회(서버 전용). 페이지는 ISR(`revalidate`)로 캐시하고 파이프라인이 `/api/revalidate`로 갱신한다.
