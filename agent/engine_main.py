"""Standalone PyInstaller entry point for the DeskPilot local FastAPI engine."""
import uvicorn
from agent.server import create_app


def main() -> None:
    app = create_app()
    uvicorn.run(
        app,
        host='127.0.0.1',
        port=8776,
        proxy_headers=False,
        access_log=False,
        log_config=None,
    )


if __name__ == '__main__':
    main()
