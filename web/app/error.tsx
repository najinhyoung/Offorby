"use client";

import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="space-y-4 rounded border border-dashed border-line px-3 py-10 text-center">
      <h1 className="text-xl font-bold">데이터를 불러오지 못했습니다</h1>
      <p className="text-sm text-muted">일시적인 문제일 수 있습니다. 잠시 후 다시 시도해 주세요.</p>
      <button
        type="button"
        onClick={reset}
        className="rounded border border-line bg-card px-4 py-2 text-sm font-medium hover:underline"
      >
        다시 시도
      </button>
    </div>
  );
}
