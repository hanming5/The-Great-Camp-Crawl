"""Refresh the public directory indexes without recopying dossiers."""
from build_mkdocs import main

if __name__ == "__main__":
    raise SystemExit(main(indexes_only=True))
