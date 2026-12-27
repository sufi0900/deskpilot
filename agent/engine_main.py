"""Standalone PyInstaller entry point for the DeskPilot local FastAPI engine."""
import os
import uvicorn
from agent.server import create_app


def main() -> None:
    port = int(os.environ.get('DESKPILOT_PORT', '8776'))
    app = create_app()
    uvicorn.run(
        app,
        host='127.0.0.1',
        port=port,
        proxy_headers=False,
        access_log=False,
        log_config=None,
    )


if __name__ == '__main__':
    main()
