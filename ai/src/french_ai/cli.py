import argparse
import os

import uvicorn

from french_ai import DEFAULT_HOST, DEFAULT_PORT


def main(argv: list[str] | None = None) -> None:
    """Run the french-ai command line.

    Args:
        argv: arguments without the program name; defaults to sys.argv.
    """
    parser = argparse.ArgumentParser(prog="french-ai")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve", help="start the local API server")
    serve.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("FRENCH_AI_PORT", DEFAULT_PORT)),
        help=f"port to listen on (default {DEFAULT_PORT}, or FRENCH_AI_PORT)",
    )
    serve.add_argument(
        "--reload",
        action="store_true",
        help="restart when the code changes (development)",
    )
    args = parser.parse_args(argv)

    if args.command == "serve":
        uvicorn.run(
            "french_ai.server:create_app",
            factory=True,
            host=DEFAULT_HOST,
            port=args.port,
            reload=args.reload,
        )
