import Link from "next/link";
import { ReputationBadge, type BadgeScore } from "@/components/ReputationBadge";

/** 대통령 이름 옆 "※ 미확인" 표시. 눈에는 ※(툴팁), 스크린리더에는 문장으로 읽힌다. 홈과 대통령 상세가 같이 쓴다. */
export function UnverifiedMark() {
  const text = "대통령실 누리집에서 아직 확인되지 않았습니다";
  return (
    <>
      <span className="ml-1 text-xs font-normal text-muted" title={text} aria-hidden="true">
        ※
      </span>
      <span className="sr-only"> ({text})</span>
    </>
  );
}

/** 인물 상세(의원·대통령) 공통 머리말: 목록 링크, 이름(h1), 한 줄 설명, 평판등급(준비 중) 배지. */
export function PersonHeader({
  name,
  nameSuffix,
  subtitle,
  score,
}: {
  name: string;
  nameSuffix?: React.ReactNode; // 한자 이름, 미확인 표시 등
  subtitle: React.ReactNode;
  score: BadgeScore | null;
}) {
  return (
    <>
      <Link href="/" className="text-sm text-accent hover:underline">
        ← 목록
      </Link>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">
            {name}
            {nameSuffix}
          </h1>
          <p className="text-muted">{subtitle}</p>
        </div>
        <ReputationBadge score={score} />
      </header>
    </>
  );
}
