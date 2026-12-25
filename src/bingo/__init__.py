import runpy
from pathlib import Path


def main() -> None:
    """`uv run bingo`: gera as cartelas (mesmo que `uv run bingo.py`)."""
    raiz = Path(__file__).resolve().parents[2]
    runpy.run_path(str(raiz / "bingo.py"), run_name="__main__")
