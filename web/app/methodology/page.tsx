import type { Metadata } from "next";
import Link from "next/link";
import { GradeChip } from "@/components/ReputationBadge";
import { GRADE_LABELS, gradeCriterion } from "@/lib/grade";

// docs/methodology.md(v5)를 그대로 옮긴 정적 페이지. 문장을 바꾸려면 md를 먼저 고치고 여기에 반영한다.
export const metadata: Metadata = {
  title: "평판등급(준비 중) 산정 방법 — Offorby",
  description: "Offorby 평판등급이 어떤 자료로, 어떻게 계산되는지 설명합니다.",
};

const SOURCES: [string, string, string][] = [
  ["뉴스(Google News)", "기사 제목", "20%"],
  [
    "뉴스 영상 댓글",
    "언론사 유튜브 채널(KBS·MBC·SBS·JTBC·YTN·연합뉴스TV·채널A·MBN·TV조선) 뉴스 영상의 댓글",
    "25%",
  ],
  ["유튜브(일반 채널)", "그 밖의 채널에서 이름으로 검색된 영상의 댓글", "25%"],
  [
    "커뮤니티(디시인사이드·보배드림·루리웹)",
    "글 제목과 본문 앞부분(500자)",
    "30% (글이 있는 사이트끼리 똑같이 나눔)",
  ],
];

const th = "border-b border-line px-3 py-2 text-left font-medium";
const td = "border-b border-line px-3 py-2";

export default function MethodologyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-8 leading-relaxed">
      <Link href="/" className="text-sm text-accent hover:underline">
        ← 목록
      </Link>

      <header className="space-y-3">
        <h1 className="text-2xl font-bold">평판등급(준비 중) 산정 방법</h1>
        <p className="text-sm text-muted">v5</p>
        <p>
          Offorby의 평판등급은 <strong>인터넷에서 그 사람에 대해 오간 말의 분위기</strong>를 100점 점수와 10단계
          등급으로 요약한 것입니다. 사람이 손으로 매기지 않으며, 아래 절차가 매일 자동으로 돌아갑니다. 이 숫자는
          정치인의 능력이나 도덕성에 대한 평가가 아니라, 최근 온라인 여론의 방향을 보여주는 지표입니다.
        </p>
      </header>

      <section aria-labelledby="h-sources" className="space-y-3">
        <h2 id="h-sources" className="text-xl font-bold">
          1. 무엇을 보나
        </h2>
        <p>네 종류의 글에서 그 사람의 이름이 들어간 것을 모읍니다.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[20rem] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  출처
                </th>
                <th scope="col" className={th}>
                  보는 것
                </th>
                <th scope="col" className={th}>
                  비중
                </th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map(([src, what, w]) => (
                <tr key={src}>
                  <td className={td}>{src}</td>
                  <td className={td}>{what}</td>
                  <td className={td}>{w}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          포털 뉴스 기사에 달린 댓글은 해당 사이트가 자동 수집을 금지하고 있어 모으지 않습니다. 대신 같은 뉴스를 다룬
          언론사 유튜브 영상의 댓글을 봅니다.
        </p>
        <p>
          기사 제목만으로 매기면 언론사의 논조가 그대로 점수가 됩니다. 그래서 사람들이 직접 쓴 댓글과 커뮤니티 글에
          80%를 둡니다.
        </p>
        <p>글 본문이나 댓글 원문은 판정 직후 지우고 저장하지 않습니다. 남기는 것은 건수와 판정 결과뿐입니다.</p>
      </section>

      <section aria-labelledby="h-judge" className="space-y-3">
        <h2 id="h-judge" className="text-xl font-bold">
          2. 어떻게 판정하나
        </h2>
        <p>모은 글 하나하나를 AI(Claude)가 읽고 세 가지를 답합니다.</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            이 글이 <strong>정말 그 사람 얘기인가</strong> (이름만 스쳐간 글은 제외)
          </li>
          <li>
            분위기가 <strong>긍정 / 중립 / 부정</strong> 중 무엇인가
          </li>
          <li>
            그 <strong>강도</strong>는 1(약함)~3(강함) 중 어느 정도인가
          </li>
        </ul>
        <p>출처별로 하루 최대 50건까지만 판정합니다.</p>
      </section>

      <section aria-labelledby="h-score" className="space-y-3">
        <h2 id="h-score" className="text-xl font-bold">
          3. 어떻게 점수로 만드나
        </h2>
        <ol className="list-decimal space-y-2 pl-6">
          <li>
            <strong>출처별 순감성</strong> = (긍정 − 부정) ÷ (긍정 + 중립 + 부정). 강도가 셀수록 더 크게 반영합니다.
          </li>
          <li>
            <strong>최근일수록 무겁게</strong>. 최근 28일만 보고, 14일 지날 때마다 영향이 절반으로 줄어듭니다.
          </li>
          <li>
            <strong>표본이 적으면 전체 평균 쪽으로 당깁니다.</strong> 글이 몇 건 안 되는 사람이 우연히 극단값을 받지 않도록,
            그 출처의 전체 평균에 해당하는 글 20건을 섞어 계산합니다. 20건이면 본인 글과 전체 평균이 절반씩 반영되고,
            수백 건이면 거의 본인 글만 반영됩니다. 글이 아예 없는 출처는 전체 평균으로 채웁니다.
          </li>
          <li>출처별 순감성을 위 비중으로 합칩니다. 커뮤니티 30%는 사이트 수로 똑같이 나눕니다(세 곳이면 10%씩).</li>
          <li>
            <strong>점수 = 50 + 50 × (합산 순감성 − 그날 전체 평균)</strong>. 50점은 &quot;그날 전체 평균과 같다&quot;는
            뜻입니다. 50점보다 높으면 평균보다 반응이 좋고, 낮으면 평균보다 나쁩니다. 온라인 댓글은 누구에게나 부정적인
            글이 많아서, 절대 수준이 아니라 평균과의 차이를 점수로 씁니다.
          </li>
        </ol>
      </section>

      <section aria-labelledby="h-grade" className="space-y-3">
        <h2 id="h-grade" className="text-xl font-bold">
          4. 등급
        </h2>
        <p>등급은 두 가지 방식으로 정합니다.</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            <strong>S·AAA·AA는 절대 기준</strong>입니다. 점수가 90점·80점·70점 이상이면 다른 사람과 상관없이 받습니다.
          </li>
          <li>
            <strong>A부터 F까지는 상대 기준</strong>입니다. 70점 미만인 사람들을 점수 순으로 세워 아래 비율로 나눕니다.
            가운데가 가장 많고 양 끝이 적은 종 모양입니다.
          </li>
        </ul>
        <table className="w-full max-w-md border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={th}>
                등급
              </th>
              <th scope="col" className={th}>
                기준
              </th>
            </tr>
          </thead>
          <tbody>
            {GRADE_LABELS.map((label, i) => (
              <tr key={label}>
                <td className={td}>
                  <GradeChip grade={i + 1}>{label}</GradeChip>
                </td>
                <td className={td}>{gradeCriterion(i + 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          상대 기준 등급은 그날 점수가 있는 사람들 사이의 순위입니다. 내 점수가 그대로여도 다른 사람 점수가 바뀌면 등급이
          달라질 수 있습니다. 점수가 같으면 같은 등급입니다. F는 &quot;절대적으로 나쁘다&quot;가 아니라 &quot;점수가 있는 사람 중
          하위 5%&quot;라는 뜻입니다.
        </p>
        <p>화면에서는 등급이 높을수록 빨간색, 낮을수록 파란색으로 표시합니다.</p>
        <p>
          28일 동안 판정된 글이 <strong>10건 미만</strong>이면 점수·등급을 내지 않고 &quot;데이터 부족&quot;으로
          표시합니다.
        </p>
      </section>

      <section aria-labelledby="h-limits" className="space-y-3">
        <h2 id="h-limits" className="text-xl font-bold">
          5. 한계
        </h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            뉴스 제목은 언론사의 논조가 섞이고, 정치인끼리의 공방이 많아 &quot;A가 B를 비판&quot;이라는 제목이 B의
            부정으로 집계됩니다. 그래서 뉴스 제목 비중을 20%로 낮추고, 사람들이 직접 쓴 글(댓글·커뮤니티 글)을 80%로
            둡니다.
          </li>
          <li>
            유튜브 댓글(뉴스 영상·일반 채널 모두)은 영상 주제와 무관한 글이 많습니다. AI가 &quot;그 사람 얘기가
            아님&quot;으로 걸러내지만 완벽하지 않습니다.
          </li>
          <li>
            커뮤니티는 자동 수집을 허용하는 세 곳(디시인사이드 정치 관련 갤러리 네 곳, 보배드림 정치 게시판, 루리웹
            정치유머 게시판의 정치·사회 글)만 봅니다. 사이트마다 정치 성향이 한쪽으로 기울어 있을 수 있어, 커뮤니티
            전체를 30%로 묶고 그 안에서는 글이 많은 사이트가 좌우하지 않도록 사이트별로 똑같이 나눕니다. 그래도 수집을
            금지한 사이트(에펨코리아·엠엘비파크·클리앙·뽐뿌·더쿠 등)의 여론은 반영되지 않습니다.
          </li>
          <li>커뮤니티 글은 제목에 이름이 들어간 글만 찾습니다. 본문에만 이름이 나오는 글은 놓칩니다.</li>
          <li>동명이인은 구분하지 못합니다.</li>
          <li>
            표본이 적으면 전체 평균(50점) 쪽으로 당기는 방식이라 점수 자체는 40~60점대에 모입니다. 그래서 A 이하 등급은
            점수 구간이 아니라 순위로 나눕니다.
          </li>
          <li>
            글이 적은 사람은 가운데 등급(C+ 부근)에 모입니다. 높은 등급과 낮은 등급은 글이 충분히 쌓인 사람에게서 주로
            나옵니다.
          </li>
          <li>
            글이 많은 사람일수록 점수가 낮은 경향이 조금 남아 있습니다. 논란이 있을 때 글이 늘어나기 때문이며, 실제
            온라인 반응을 반영한 것입니다.
          </li>
          <li>
            방법은 바뀔 수 있으며, 바뀌면 이 문서와 <code className="rounded bg-card px-1">method_version</code>을 함께
            올립니다.
          </li>
          <li>
            v2(2026-11-22): 등급 표기를 1~10등급에서 S~F로 변경, 뉴스 영상 댓글 출처 추가, 출처 비중 조정(뉴스 50→40,
            유튜브 30→뉴스 영상 20 + 일반 20).
          </li>
          <li>
            v3(2026-11-22): S·AAA·AA는 절대 기준으로 두고, A~F는 순위 비율(5·10·20·30·20·10·5%)로 나누도록 변경.
          </li>
          <li>
            v4(2026-11-29): 뉴스 제목 비중 40→20%, 댓글 25%씩, 커뮤니티 20→30%. 커뮤니티 글은 제목뿐 아니라 본문
            앞부분도 읽고, 보배드림·루리웹을 추가.
          </li>
          <li>
            v5(2026-12-13): 표본이 적을 때 50점이 아니라 전체 평균 쪽으로 당기고, 글이 없는 출처는 전체 평균으로
            채우며, 50점을 그날 전체 평균으로 맞춤. v4까지는 글이 적은 사람(주로 뉴스 제목만 있는 사람)이 평균보다 높게
            나오는 치우침이 있었습니다.
          </li>
        </ul>
      </section>

      <section aria-labelledby="h-data" className="space-y-3">
        <h2 id="h-data" className="text-xl font-bold">
          6. 데이터
        </h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>수집·판정 코드와 이 문서는 모두 공개 저장소에 있습니다.</li>
          <li>저장하는 것: 인물별·출처별·일별 긍정/중립/부정 건수, 점수, 등급, 뉴스 기사 제목과 링크.</li>
          <li>저장하지 않는 것: 댓글·게시글 원문, 작성자 정보.</li>
        </ul>
      </section>
    </article>
  );
}
