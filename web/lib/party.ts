// 정당 색(지도·범례용). 공식 색에서 채도만 조금 낮춘 값. 라이트·다크 공통.
// 색만으로 구분하지 않도록 화면에는 항상 정당 이름을 글자로 함께 적는다.
const PARTY_COLORS: Record<string, string> = {
  더불어민주당: "#2b6cc4",
  국민의힘: "#d9453c",
  조국혁신당: "#1f3f8f",
  개혁신당: "#ee8a2a",
  진보당: "#c2356f",
  기본소득당: "#2bb3a3",
  사회민주당: "#e2a03a",
  무소속: "#8a8f98",
};

const OTHER_PARTY_COLOR = "#b0b4ba";

export function partyColor(party: string): string {
  return PARTY_COLORS[party] ?? OTHER_PARTY_COLOR;
}
