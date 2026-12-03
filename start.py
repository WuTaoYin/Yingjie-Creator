"""Start the Creator workbench on loopback by default."""
from pathlib import Path
import argparse
import os
import sys

import uvicorn


def main() -> None:
    parser = argparse.ArgumentParser(description="Start the Yingjie Creator workbench")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=5198, type=int)
    args = parser.parse_args()
    if args.host not in {"127.0.0.1", "::1", "localhost"} and len(os.environ.get("CREATOR_API_TOKEN", "")) < 32:
        parser.error("Non-loopback binding requires CREATOR_API_TOKEN of at least 32 characters.")
    sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
    uvicorn.run("mvp.app:app", host=args.host, port=args.port, proxy_headers=False)


if __name__ == "__main__":
    main()
