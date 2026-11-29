"""pipeline/python, pipeline/claude 모듈을 테스트에서 바로 import할 수 있게 경로를 잡는다."""
import pathlib
import sys

PIPELINE = pathlib.Path(__file__).resolve().parents[1]
for sub in ("python", "claude"):
    p = str(PIPELINE / sub)
    if p not in sys.path:
        sys.path.insert(0, p)
