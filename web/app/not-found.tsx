import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "찾을 수 없는 페이지 | Offorby" };

export default function NotFound() {
  return (
    <div className="space-y-4 rounded border border-dashed border-line px-3 py-10 text-center">
      <h1 className="text-xl font-bold">페이지를 찾을 수 없습니다</h1>
      <p className="text-sm text-muted">주소가 바뀌었거나, 현재 목록에 없는 인물일 수 있습니다.</p>
      <Link href="/" className="inline-block text-sm text-accent hover:underline">
        ← 목록으로
      </Link>
    </div>
  );
}
